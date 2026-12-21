import type { Scheduler } from 'convex/server'
import { internal } from '../_generated/api'
import type { Doc } from '../_generated/dataModel'
import { caseUrl } from './site'

/**
 * What the operators of this site get told, and how loudly.
 *
 * Almost everything worth knowing about happens here rather than in the
 * Next.js app: a case action, a submission, an opt-out, a model refusing, X
 * going down. The frontend's Sentry SDK cannot see any of it, because Convex
 * functions run in Convex's own runtime and never load it. This module is the
 * other half — the same Sentry project, reached over plain HTTP.
 *
 * Two things shape the design.
 *
 * **A mutation cannot make a network call.** Convex's runtime gives `fetch`
 * to actions only, so every notification is scheduled rather than sent, and
 * `convex/observability.ts` does the sending. That constraint turns out to be
 * the behaviour we wanted anyway: a scheduled function only runs if the
 * transaction that scheduled it commits, so a mutation that fails half-way
 * cannot announce a case action that never happened.
 *
 * **The free plan bills errors and logs separately**, and by wildly different
 * measures — five thousand error events a month, against five gigabytes of
 * structured logs. So the level a caller picks is not decoration; it decides
 * which allowance the notification spends. See `NoticeLevel`.
 */

/**
 * How loud, and therefore where it goes.
 *
 * - `info` becomes a **Sentry log**. Byte-metered against an allowance this
 *   site cannot realistically exhaust, queryable by attribute, and alertable
 *   through a saved log query. This is where the case-activity feed lives:
 *   every history entry, every submission, every new account, every opt-out.
 *   None of it is a problem, all of it is worth watching go by.
 *
 * - `warning` and above become **Sentry issues**, which cost from the small
 *   allowance and carry the whole issue workflow — assignment, resolution,
 *   regression detection, and a mute button per issue. Reserved for the two
 *   things that are not a feed: something broke, or something is sitting
 *   waiting for a person.
 *
 * Choosing the level is therefore the only judgement a caller has to make,
 * and getting it wrong is visible rather than silent: the notification still
 * arrives, in the wrong stream.
 */
export type NoticeLevel = 'info' | 'warning' | 'error' | 'fatal'

/**
 * The stable machine key an alert rule matches on.
 *
 * Dotted and lower-case rather than the kebab-case used for domain values
 * elsewhere in this schema, because these are not domain values — they are
 * Sentry tag values, written the way Sentry queries read (`event:case.history
 * kind:publication`). Keeping them in one union is what makes it possible to
 * write down, in `OBSERVABILITY.md`, the complete list of things this site
 * can tell you about, and be sure the list is complete.
 *
 * Add to this union rather than passing a string, so a new notification
 * cannot ship without appearing in the documented set.
 */
export type NoticeEvent =
  /* ---- The case-activity feed (info) ---- */
  /** Any entry appended to a case's public history. Carries `kind`. */
  | 'case.history'
  /** A case record created, by whichever of the three channels. */
  | 'case.created'
  /** A submission arrived for a case that already existed. */
  | 'case.resubmitted'
  /** An account signed in for the first time and was provisioned. */
  | 'user.created'
  /** An account changed its X handle — the identifier authorship compares. */
  | 'user.renamed'
  /** Someone opted out of, or back into, automated replies from the bot. */
  | 'optout.bot'
  /** An account opted out of evaluation, or asked to be restored. */
  | 'optout.evaluation'
  /** A submission a gate deliberately refused. Not a fault; worth counting. */
  | 'submission.refused'
  /** A scheduled job started or finished, so its silence becomes detectable. */
  | 'cron.ran'

  /* ---- Waiting for a person (warning) ---- */
  /** Something is queued for a moderator and nothing else will move it. */
  | 'moderator.attention'
  /** A case has been waiting longer than the reply this site promises. */
  | 'moderator.overdue'
  /** Today's model spend hit the ceiling; panels are refusing to start. */
  | 'budget.exhausted'
  /** Today's model spend is close enough to the ceiling to be worth knowing. */
  | 'budget.warning'

  /* ---- Something broke (error) ---- */
  /** The X API failed, or returned something unusable. */
  | 'x.failure'
  /**
   * A model run failed outright, so no draft exists to review.
   *
   * This is also where a model provider being down arrives. There is no
   * separate `provider.failure`, because there is no place to raise one
   * honestly: `lib/llm.ts` throws from plain functions with no Convex context
   * to report through, and inferring the provider from the error text would
   * be guessing. The `error` attribute carries the provider's own message,
   * which names the model and the status it returned — enough to tell an
   * outage from a bug without pretending to a distinction the code cannot
   * actually make.
   */
  | 'panel.failed'
  /**
   * A scheduled job did not do its whole job. Two levels, two meanings:
   * `error` when it threw and stopped, `warning` when it completed but hit a
   * cap that silently truncated its work.
   */
  | 'cron.failed'
  /** A request arrived claiming to be from X and was not. */
  | 'webhook.rejected'

/**
 * Attribute values, restricted to what both destinations can carry.
 *
 * Sentry issue *tags* are strings, while log attributes are typed. Keeping
 * the union this narrow means one payload serves both without a caller ever
 * having to know which stream their notice will land in — `convex/
 * observability.ts` stringifies for tags and preserves types for logs.
 */
export type NoticeAttributes = Readonly<Record<string, string | number | boolean | undefined>>

export interface Notice {
  readonly event: NoticeEvent
  readonly level: NoticeLevel
  /**
   * One sentence, written for whoever reads the notification on a phone.
   * It is the issue title and the log body, so it should say what happened
   * and to which case, not merely name a category.
   */
  readonly message: string
  /**
   * The case this concerns, if any. Turned into a `case_id` tag and a
   * clickable link to the case page — the difference between a notification
   * you can act on and one you have to go looking for.
   */
  readonly caseId?: string
  /**
   * Splits an event key into separate issues. Two provider failures group
   * together under `provider.failure`, which is right until one provider is
   * down and the other is not; passing the provider name here keeps them
   * apart so one can be muted without hiding the other. Ignored for logs,
   * which are not grouped at all.
   */
  readonly group?: string
  readonly attributes?: NoticeAttributes
}

/** Anything that can schedule: a mutation's context, or an action's. */
type SchedulingCtx = { readonly scheduler: Scheduler }

/**
 * Queue a notification, to be sent once the surrounding transaction commits.
 *
 * Deliberately returns nothing and cannot fail in a way a caller has to
 * handle. Telemetry that can break the thing it observes is worse than no
 * telemetry: a moderator must never be unable to publish a case because
 * Sentry is down. The send itself is fallible and says so — see the result
 * type in `convex/observability.ts` — but that failure stays inside the
 * scheduled action, where its only consequence is a line in the Convex log.
 */
export async function notify(ctx: SchedulingCtx, notice: Notice): Promise<void> {
  await ctx.scheduler.runAfter(0, internal.observability.send, {
    event: notice.event,
    level: notice.level,
    message: notice.message,
    caseId: notice.caseId,
    group: notice.group,
    attributes: serializeAttributes(notice.attributes),
    caseUrl: notice.caseId ? caseUrl(notice.caseId) : undefined,
  })
}

/**
 * Run something, report it if it throws, and let it throw anyway.
 *
 * The pipelines in this codebase deliberately do not catch — there are
 * comments saying so at `interpretations.ts`, `resolutions.ts` and elsewhere,
 * because every fallback they used to have produced a plausible-looking
 * result from a run that had not really happened. A failed panel must stay
 * failed: the case keeps no draft, the request keeps its `pending` status,
 * and the scheduled job is marked failed on the moderator's queue.
 *
 * That policy is right and it has one cost — the failure is only visible to
 * someone who happens to look at the queue. This wrapper pays that cost off
 * without touching the policy: it re-throws every error unchanged, so control
 * flow is exactly what it was, and adds nothing but a notification on the way
 * past.
 *
 * Note the ordering. The notice is scheduled from an action context, so
 * unlike a mutation's it is not tied to a transaction that is about to roll
 * back; scheduling it before re-throwing is what makes it survive.
 */
export async function reportingFailures<T>(
  ctx: SchedulingCtx,
  context: {
    readonly event: NoticeEvent
    /** What was being attempted, e.g. 'Interpretation panel for LC-2026-0007'. */
    readonly what: string
    readonly caseId?: string
    readonly group?: string
    readonly attributes?: NoticeAttributes
  },
  run: () => Promise<T>,
): Promise<T> {
  try {
    return await run()
  } catch (error) {
    await notify(ctx, {
      event: context.event,
      level: 'error',
      message: `${context.what} failed: ${summarize(error)}`,
      caseId: context.caseId,
      group: context.group,
      attributes: { ...context.attributes, error: summarize(error, 1000) },
    })
    throw error
  }
}

/** One entry in a case's public history, as stored. */
export type HistoryEvent = Doc<'cases'>['history'][number]

/**
 * Append to a case's history and report what was appended. The only way to
 * write history.
 *
 * Before this existed, twenty-odd call sites across eight files each spelled
 * out `history: [...record.history, entry]` in their own `db.patch`. That is
 * fine until something needs to happen on *every* history write — and then it
 * is twenty places to remember, of which the twenty-first, written next
 * month, is the one that gets forgotten. A case's history is the record this
 * whole site is for; "we were told about every entry except the ones added
 * after August" is not a property worth having.
 *
 * So the array-building and the reporting are one operation, and a caller
 * cannot do the first without the second. It reads as a substitution at each
 * site — `history: await appendHistory(ctx, caseId, record.history, entry)` —
 * which is deliberate: the point was a chokepoint, not a rewrite of how
 * history is written.
 *
 * Takes the existing entries rather than the document so that `createCase`,
 * which is inserting rather than patching and has no prior record, can pass
 * `[]` and go through the same door as everything else.
 */
export async function appendHistory(
  ctx: SchedulingCtx,
  caseId: string,
  existing: readonly HistoryEvent[],
  ...entries: readonly HistoryEvent[]
): Promise<HistoryEvent[]> {
  for (const entry of entries) {
    await notify(ctx, {
      event: 'case.history',
      level: 'info',
      message: `${caseId} — ${entry.title}`,
      caseId,
      attributes: {
        kind: entry.kind,
        actor: entry.actor,
        // Whether the actor proved they were the account they claim to be.
        // Worth having on the feed: an unsealed author comment and a sealed
        // one are the same shape and very different facts.
        sealed: entry.sealed,
        protocol_version: entry.protocolVersion,
        detail: truncate(entry.detail, 500),
      },
    })
  }
  return [...existing, ...entries]
}

function truncate(text: string, limit: number): string {
  return text.length > limit ? `${text.slice(0, limit - 1)}…` : text
}

/**
 * Flatten to the string map Convex's validators accept.
 *
 * The typed union above is for the caller's benefit; by the time this crosses
 * a scheduled-function boundary it has to be a value Convex can validate, and
 * a record of strings is the shape that survives without a validator per
 * attribute. Absent entries are dropped rather than sent as "undefined",
 * which would show up in Sentry as a tag whose value is the word undefined.
 */
function serializeAttributes(attributes: NoticeAttributes | undefined): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [key, value] of Object.entries(attributes ?? {})) {
    if (value === undefined) continue
    out[key] = typeof value === 'string' ? value : String(value)
  }
  return out
}

/**
 * A one-line summary of something that went wrong, safe to put in a title.
 *
 * Sentry groups issues by title, so an unbounded message — a provider's error
 * body, say, with a request id in it — makes every occurrence its own issue
 * and the grouping useless. Truncating is what keeps "Anthropic failed" one
 * issue with a count rather than four hundred issues with one each. The full
 * text still travels, as an attribute.
 */
export function summarize(error: unknown, limit = 200): string {
  const text = error instanceof Error ? error.message : String(error)
  const flat = text.replace(/\s+/g, ' ').trim()
  return flat.length > limit ? `${flat.slice(0, limit - 1)}…` : flat
}
