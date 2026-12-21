import { v } from 'convex/values'
import { internalAction, internalMutation } from './_generated/server'
import { notify, reportingFailures } from './lib/observe'

/**
 * The one place in the Convex half of this app that talks to Sentry.
 *
 * It exists because Convex's runtime has no Sentry SDK it could use. The
 * Node SDK needs Node internals and OpenTelemetry hooks that are not there;
 * Convex's own Sentry integration is a Pro-plan dashboard feature, covers
 * uncaught exceptions only, and would say nothing about a case being
 * published. What Sentry does have is a documented ingest protocol, and it is
 * small enough to speak directly: newline-delimited JSON, one POST.
 *
 * Callers do not come here. They call `notify()` in `lib/observe.ts`, which
 * schedules `send` below — see that file for why the indirection is load
 * bearing rather than incidental.
 */

/* ---------------------------------------------------------------------------
   Configuration, read in one place.

   Set on the Convex deployment, not in .env.local: Convex functions do not
   read that file. `npx convex env set SENTRY_DSN https://…`
--------------------------------------------------------------------------- */

/**
 * A parsed DSN, or the reason there isn't one.
 *
 * Unset is a supported state, not a failure — a deployment with no DSN simply
 * does not report, which is what makes a fresh clone and a local `convex dev`
 * work with no account and no noise. Malformed is different: someone meant to
 * turn this on and it is silently off, so that case says so out loud.
 */
type DsnResult =
  | { readonly kind: 'configured'; readonly endpoint: string }
  | { readonly kind: 'absent' }
  | { readonly kind: 'malformed'; readonly reason: string }

function parseDsn(): DsnResult {
  const raw = process.env.SENTRY_DSN
  if (!raw) return { kind: 'absent' }
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return { kind: 'malformed', reason: 'not a URL' }
  }
  const publicKey = url.username
  const projectId = url.pathname.replace(/^\/+/, '')
  if (!publicKey) return { kind: 'malformed', reason: 'no public key before the @' }
  if (!projectId) return { kind: 'malformed', reason: 'no project id after the host' }
  // The ingest endpoint a DSN denotes. Authenticating by query parameter
  // rather than the X-Sentry-Auth header: both are supported, and one fewer
  // header is one fewer thing to get subtly wrong.
  return {
    kind: 'configured',
    endpoint: `${url.protocol}//${url.host}/api/${projectId}/envelope/?sentry_key=${publicKey}&sentry_version=7`,
  }
}

/** Which deployment a notification came from. Defaults to the honest answer. */
const ENVIRONMENT = process.env.SENTRY_ENVIRONMENT ?? 'development'

/**
 * Which Convex backend, so a dev deployment's events are never mistaken for
 * production's even if someone forgets to set SENTRY_ENVIRONMENT. Convex
 * supplies this URL itself; the subdomain is the deployment name.
 */
const DEPLOYMENT = (() => {
  const raw = process.env.CONVEX_CLOUD_URL
  if (!raw) return 'unknown'
  try {
    return new URL(raw).hostname.split('.')[0] ?? 'unknown'
  } catch {
    return 'unknown'
  }
})()

/** Sentry's numeric severity scale, which the log protocol wants alongside the name. */
const SEVERITY_NUMBER = { info: 9, warning: 13, error: 17, fatal: 21 } as const

const SDK = { name: 'logthiscall.convex', version: '1.0.0' } as const

/* ---------------------------------------------------------------------------
   Sending.
--------------------------------------------------------------------------- */

/**
 * What became of one notification.
 *
 * Returned rather than thrown, because every one of these is a normal thing
 * that can happen to telemetry and none of them is a reason to fail the work
 * being observed. `send` is scheduled, so nothing awaits this — it is here so
 * the Convex log says which of the five it was, and so the self-test below
 * can report a real verdict rather than "no exception".
 */
type SendResult =
  | { readonly kind: 'sent' }
  | { readonly kind: 'skipped'; readonly reason: string }
  | { readonly kind: 'rateLimited' }
  | { readonly kind: 'rejected'; readonly status: number; readonly body: string }
  | { readonly kind: 'unreachable'; readonly reason: string }

/** 32 hex characters, which is the only form Sentry accepts for an id. */
function sentryId(): string {
  return crypto.randomUUID().replace(/-/g, '')
}

/**
 * One envelope: a header line, an item header line, and the item.
 *
 * Deliberately hand-built. The format is stable and three lines long, and a
 * dependency that only works in one of Convex's two runtimes would be a worse
 * trade than owning this much JSON.
 */
function envelope(header: object, itemHeader: object, item: object): string {
  return `${JSON.stringify(header)}\n${JSON.stringify(itemHeader)}\n${JSON.stringify(item)}\n`
}

interface Payload {
  readonly event: string
  readonly level: 'info' | 'warning' | 'error' | 'fatal'
  readonly message: string
  readonly caseId?: string
  readonly caseUrl?: string
  readonly group?: string
  readonly attributes: Record<string, string>
}

/**
 * The tags every notification carries, whichever stream it lands in. These
 * are what alert rules and saved queries filter on, so the set is fixed here
 * rather than left to each caller to remember.
 */
function commonTags(payload: Payload): Record<string, string> {
  return {
    ...payload.attributes,
    event: payload.event,
    environment: ENVIRONMENT,
    deployment: DEPLOYMENT,
    ...(payload.caseId ? { case_id: payload.caseId } : {}),
    ...(payload.caseUrl ? { case_url: payload.caseUrl } : {}),
  }
}

/**
 * An `info` notice, as a Sentry log.
 *
 * Logs are billed by volume against an allowance five gigabytes wide, so the
 * case-activity feed can be complete rather than sampled — which is the whole
 * point of it. A `trace_id` is generated per entry because the protocol wants
 * one and there is no ambient trace here to inherit.
 */
function logEnvelope(payload: Payload): string {
  const attributes: Record<string, { value: string; type: 'string' }> = {}
  for (const [key, value] of Object.entries(commonTags(payload))) {
    attributes[key] = { value, type: 'string' }
  }
  return envelope(
    { sdk: SDK },
    { type: 'log', item_count: 1, content_type: 'application/vnd.sentry.items.log+json' },
    {
      version: 2,
      items: [
        {
          timestamp: Date.now() / 1000,
          level: payload.level,
          body: payload.message,
          trace_id: sentryId(),
          severity_number: SEVERITY_NUMBER[payload.level],
          attributes,
        },
      ],
    },
  )
}

/**
 * A `warning` or worse, as a Sentry issue — the stream that has a mute
 * button, an assignee and a resolved state.
 *
 * The fingerprint is the part that matters. Left to itself Sentry groups by
 * message text, so "Case LC-2026-0007 is overdue" and "Case LC-2026-0008 is
 * overdue" would be two unrelated issues and the hundredth would be the
 * hundredth. Grouping on the event key instead gives one issue per *kind* of
 * problem, with a count and a list of affected cases inside it — which is
 * both the readable form and the one where muting a category actually mutes
 * the category. `group` splits a key where one issue would be too coarse.
 */
function issueEnvelope(payload: Payload): string {
  const eventId = sentryId()
  return envelope(
    { event_id: eventId, sent_at: new Date().toISOString(), sdk: SDK },
    { type: 'event' },
    {
      event_id: eventId,
      timestamp: Date.now() / 1000,
      platform: 'node',
      logger: 'convex',
      level: payload.level,
      environment: ENVIRONMENT,
      server_name: DEPLOYMENT,
      message: { formatted: payload.message },
      fingerprint: payload.group ? [payload.event, payload.group] : [payload.event],
      tags: commonTags(payload),
    },
  )
}

async function post(payload: Payload): Promise<SendResult> {
  const dsn = parseDsn()
  if (dsn.kind === 'absent') return { kind: 'skipped', reason: 'SENTRY_DSN is not set' }
  if (dsn.kind === 'malformed') return { kind: 'skipped', reason: `SENTRY_DSN is ${dsn.reason}` }

  const body = payload.level === 'info' ? logEnvelope(payload) : issueEnvelope(payload)

  let response: Response
  try {
    response = await fetch(dsn.endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/x-sentry-envelope' },
      body,
      // Sentry is not on the critical path of anything. If it cannot answer
      // in ten seconds, give up rather than hold a scheduled function open.
      signal: AbortSignal.timeout(10_000),
    })
  } catch (error) {
    return { kind: 'unreachable', reason: error instanceof Error ? error.message : String(error) }
  }

  // A 429 is the per-key rate limit doing its job — the ceiling that stops a
  // runaway loop spending a month's allowance in an hour. Not an error.
  if (response.status === 429) return { kind: 'rateLimited' }
  if (!response.ok) {
    return { kind: 'rejected', status: response.status, body: (await response.text()).slice(0, 300) }
  }
  return { kind: 'sent' }
}

/**
 * Send one notification. Scheduled by `notify()`; never called directly.
 *
 * It cannot throw. A scheduled function that fails is itself a failed job in
 * the Convex dashboard, so a broken DSN would manufacture exactly the kind of
 * recurring noise this whole change exists to make meaningful.
 */
export const send = internalAction({
  args: {
    event: v.string(),
    level: v.union(v.literal('info'), v.literal('warning'), v.literal('error'), v.literal('fatal')),
    message: v.string(),
    caseId: v.optional(v.string()),
    caseUrl: v.optional(v.string()),
    group: v.optional(v.string()),
    attributes: v.record(v.string(), v.string()),
  },
  returns: v.null(),
  handler: async (_ctx, args) => {
    const result = await post(args)
    // Only the failures are worth a line, and `skipped` is not a failure —
    // it is what every deployment without a DSN does on every notification,
    // and logging it would bury the Convex log in the normal case.
    if (result.kind === 'rejected') {
      console.error(`Sentry rejected ${args.event}: HTTP ${result.status} ${result.body}`)
    } else if (result.kind === 'unreachable') {
      console.error(`Sentry unreachable for ${args.event}: ${result.reason}`)
    }
    return null
  },
})

/* ---------------------------------------------------------------------------
   The queue nobody is watching.
--------------------------------------------------------------------------- */

/**
 * One business day after an instant, in UTC, ignoring public holidays.
 *
 * An approximation, and deliberately the forgiving kind. Every case page and
 * the rules promise a reply within one business day, so the question this
 * answers is "has that promise been broken", and being wrong in the direction
 * of asking too early costs a glance at a dashboard, while being wrong the
 * other way means the promise quietly failed. Holidays are not modelled
 * because the operator's jurisdiction is not known here — see the four
 * placeholders still in `src/data/legal.tsx`.
 */
function oneBusinessDayAfter(iso: string): number {
  const at = new Date(iso)
  if (Number.isNaN(at.getTime())) return Number.POSITIVE_INFINITY
  const due = new Date(at.getTime() + 24 * 60 * 60 * 1000)
  // 0 = Sunday, 6 = Saturday. Landing on either pushes to the next weekday.
  while (due.getUTCDay() === 0 || due.getUTCDay() === 6) {
    due.setUTCDate(due.getUTCDate() + 1)
  }
  return due.getTime()
}

/**
 * Whether anything is waiting on a moderator past the reply this site
 * promises, reported as one notice rather than one per case.
 *
 * The promise is load bearing and structurally unenforced: `TODO.md` records
 * it as "only true if someone watches the inbox", and nothing in the product
 * watches. Every other notification here fires when something happens; this
 * one has to fire when something *fails to*, which is why it needs a clock of
 * its own rather than a hook on a mutation.
 *
 * The measure is the last history entry, not the submission date. History
 * entries carry a full instant and every step writes one, so "the last thing
 * that happened to this case" is both the honest reading of how long someone
 * has been waiting and the one that resets when a moderator does act.
 *
 * Aggregated on purpose. Fifteen overdue cases is one fact about the queue,
 * not fifteen; sending it per case would produce exactly the flood that
 * teaches someone to mute the alert that matters most.
 */
export const checkModeratorQueue = internalMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx): Promise<null> =>
    scheduledJob(ctx, 'moderator queue check', async () => {
      const now = Date.now()
      const cases = await ctx.db.query('cases').take(1000)

      const overdue: Array<{ caseId: string; waitingSince: string; reason: string }> = []
      for (const record of cases) {
        if (record.suppressed) continue
        const reason =
          // A draft or a no-prediction finding is waiting for a person
          // whatever the case's confirmation says. The published-and-
          // redrafted case is the reason this no longer tests for
          // `awaiting-review`: its reading stays up while the redraft waits,
          // so the state that used to mark the wait is gone while the wait is
          // real.
          record.draft || record.noPrediction
            ? 'awaiting editorial review'
            : record.restoreRequested
              ? 'awaiting restoration review'
              : record.awaitingAttribution
                ? 'awaiting an attribution check'
                : undefined
        if (!reason) continue
        const last = record.history[record.history.length - 1]
        if (!last) continue
        if (oneBusinessDayAfter(last.date) > now) continue
        overdue.push({ caseId: record.caseId, waitingSince: last.date, reason })
      }

      if (overdue.length === 0) return { overdue_count: 0 }
      // Oldest first, so the message names the worst one rather than an arbitrary one.
      overdue.sort((a, b) => a.waitingSince.localeCompare(b.waitingSince))
      const oldest = overdue[0]!
      await notify(ctx, {
        event: 'moderator.overdue',
        level: 'warning',
        message: `${overdue.length} case(s) past the one-business-day reply, oldest ${oldest.caseId} since ${oldest.waitingSince.slice(0, 10)}`,
        caseId: oldest.caseId,
        attributes: {
          overdue_count: overdue.length,
          oldest_case: oldest.caseId,
          oldest_reason: oldest.reason,
          oldest_waiting_since: oldest.waitingSince,
          // Enough to act on without opening the dashboard, capped so a backlog
          // cannot turn one notification into an unreadable wall.
          cases: overdue
            .slice(0, 20)
            .map((entry) => entry.caseId)
            .join(', '),
        },
      })
      return { overdue_count: overdue.length }
    }),
})

type JobCtx = { readonly scheduler: Parameters<typeof notify>[0]['scheduler'] }

/**
 * Run a scheduled job so that both of the things that can happen to it are
 * reported: it finished, or it threw.
 *
 * The two belong in one helper because keeping them apart is what goes wrong.
 * A heartbeat written by hand ends up wherever the person adding it happened
 * to be in the function — and a heartbeat that fires before the last thing
 * the job does is worse than none, because it reports success for a run that
 * then failed. Here the heartbeat is unreachable unless `run` returned, so
 * placement is not a thing anyone can get wrong.
 *
 * **Why a heartbeat at all.** Sentry's free plan includes one cron monitor
 * and this project has three jobs, so instead of monitoring one and hoping,
 * each job says it ran and an alert watches for the saying to stop. That
 * covers the failure no error report can: a job that stops being scheduled
 * throws nothing, and nothing failing is exactly what it looks like.
 *
 * **Why the failure report.** A cron that throws is only a failed row in the
 * Convex dashboard. Nothing awaits it, so nothing else ever learns. For the
 * compliance job this is the likely case rather than the exotic one — it
 * opens with `getXClient()`, which throws whenever the X credentials are
 * unset or wrong.
 *
 * Whatever `run` returns is attached to the heartbeat, so a job can say how
 * much work it found without a second call.
 */
export async function scheduledJob(
  ctx: JobCtx,
  job: string,
  run: () => Promise<Record<string, string | number | boolean | undefined> | void>,
): Promise<null> {
  const attributes = await reportingFailures(
    ctx,
    { event: 'cron.failed', what: `Scheduled job "${job}"`, group: job, attributes: { job } },
    run,
  )
  await notify(ctx, {
    event: 'cron.ran',
    level: 'info',
    message: `Scheduled job "${job}" ran`,
    attributes: { ...attributes, job },
  })
  return null
}

/**
 * Prove the wiring end to end, from the Convex dashboard's function runner.
 *
 * Worth having because every failure mode of this file is silent by design.
 * A wrong DSN, a malformed envelope, a project that rejects the payload — all
 * of them look exactly like a quiet day. This sends one of each kind and
 * returns what Sentry actually said, so "is it on?" has an answer that does
 * not involve waiting for something to go wrong.
 *
 * Both entries are marked as tests in their attributes, so they can be
 * filtered out of any alert rule that would otherwise page someone.
 */
export const selfTest = internalAction({
  args: {},
  returns: v.string(),
  handler: async () => {
    const dsn = parseDsn()
    if (dsn.kind !== 'configured') {
      return `Not configured: SENTRY_DSN is ${dsn.kind === 'absent' ? 'not set' : dsn.reason}.`
    }
    const base = { attributes: { test: 'true' }, event: 'observability.selftest' }
    const asLog = await post({ ...base, level: 'info', message: 'Sentry self-test — log channel' })
    const asIssue = await post({ ...base, level: 'warning', message: 'Sentry self-test — issue channel' })
    return [
      `Deployment ${DEPLOYMENT}, environment ${ENVIRONMENT}.`,
      `Log channel: ${describe(asLog)}`,
      `Issue channel: ${describe(asIssue)}`,
    ].join('\n')
  },
})

function describe(result: SendResult): string {
  switch (result.kind) {
    case 'sent':
      return 'accepted.'
    case 'skipped':
      return `skipped — ${result.reason}.`
    case 'rateLimited':
      return 'rate limited by Sentry (HTTP 429) — the per-key limit is set lower than this burst.'
    case 'rejected':
      return `rejected with HTTP ${result.status}: ${result.body}`
    case 'unreachable':
      return `could not be reached — ${result.reason}`
  }
}
