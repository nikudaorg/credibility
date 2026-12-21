import { ConvexError } from 'convex/values'
import type { MutationCtx } from '../_generated/server'
import type { Doc } from '../_generated/dataModel'
import { internal } from '../_generated/api'
import { appendHistory, notify } from './observe'

import { CURRENT_PROTOCOL_VERSION } from './protocol'

// Re-exported so the callers that stamp it keep importing it from here,
// alongside the rest of what they use to build a case.
export { CURRENT_PROTOCOL_VERSION }

function todayIso(): string {
  return new Date().toISOString().slice(0, 10)
}

/**
 * The instant a history entry records, to the minute or better.
 *
 * History entries carry this; the case's own dates (submitted, published,
 * deadline, review date) stay plain YYYY-MM-DD. The distinction is real: a
 * deadline is a day, and giving it a time would invent a precision the
 * interpretation never had, while "what happened to this case, in what
 * order" is a sequence, and two steps on the same day are indistinguishable
 * without a clock.
 */
export function nowIso(): string {
  return new Date().toISOString()
}

/** Allocate the next sequential case identifier, e.g. LC-2026-0207. */
async function nextCaseId(ctx: MutationCtx): Promise<string> {
  const year = new Date().getFullYear()
  const counterName = `caseId-${year}`
  const counter = await ctx.db
    .query('counters')
    .withIndex('by_name', (q) => q.eq('name', counterName))
    .unique()
  const value = (counter?.value ?? 203) + 1
  if (counter) {
    await ctx.db.patch(counter._id, { value })
  } else {
    await ctx.db.insert('counters', { name: counterName, value })
  }
  return `LC-${year}-${String(value).padStart(4, '0')}`
}

/**
 * Dedup key: same host (x.com/twitter.com unified, since X still redirects
 * the old domain), same path lowercased, ignoring query string, fragment,
 * and a trailing slash. Two links to the same post normalize to the same
 * string even if copied from different places on the site. Lowercasing the
 * path is safe on X specifically because the only path segments that vary
 * are the handle — case-insensitive on X, so `x.com/Alice/...` and
 * `x.com/alice/...` are one post — and the status ID, which is numeric and
 * has no case to lose.
 */
export function normalizeSourceUrl(sourceUrl: string): string {
  const url = new URL(sourceUrl)
  const host = url.hostname.toLowerCase().replace(/^www\./, '').replace(/^twitter\.com$/, 'x.com')
  const path = url.pathname.toLowerCase().replace(/\/+$/, '') || '/'
  return `${host}${path}`
}

const X_HOSTS = new Set(['x.com', 'www.x.com', 'twitter.com', 'www.twitter.com', 'mobile.twitter.com'])

/**
 * A source URL must be an actual X status URL — `x.com/<handle>/status/<id>`
 * — and the account a case is attributed to is derived from that validated
 * handle, never from an arbitrary path. Without this, anyone could point a
 * submission at `https://anything/victim/status/1` (or `x.com.evil.com/...`)
 * and open a public case attributed to a handle they don't control. It does
 * NOT prove the post's author matches the handle — that's F2, which needs a
 * live X lookup the web form doesn't do — but it does confine attribution to
 * genuine X permalinks. Returns the lowercased handle and the post's numeric
 * ID (the ID is what the shared post-context read is keyed on).
 */
export function parseXStatusUrl(sourceUrl: string): { handle: string; tweetId: string } | null {
  let url: URL
  try {
    url = new URL(sourceUrl)
  } catch {
    return null
  }
  if (url.protocol !== 'https:') return null
  if (!X_HOSTS.has(url.hostname.toLowerCase())) return null
  const segments = url.pathname.split('/').filter(Boolean)
  // /<handle>/status/<id>  (X also serves /<handle>/statuses/<id> historically)
  const handle = segments[0]
  const statusIndex = segments.findIndex((s) => s === 'status' || s === 'statuses')
  const id = statusIndex >= 0 ? segments[statusIndex + 1] : undefined
  if (!handle || statusIndex !== 1 || !id || !/^\d+$/.test(id)) return null
  if (!/^[A-Za-z0-9_]{1,15}$/.test(handle)) return null
  return { handle: handle.toLowerCase(), tweetId: id }
}

/**
 * The week after a post in which the author can still change what it is
 * recorded as claiming (the rules §5).
 *
 * The same seven days as the submission window below, and deliberately the
 * same number: a post is loggable for as long as its claim is still being
 * made. Inside the window a self-reply can complete the claim, sharpen it,
 * correct it, or take it back, and the reading is drafted — or redrafted — to
 * match. After it the record is closed and nothing later reopens it on its
 * own.
 */
export const CLARIFICATION_WINDOW_DAYS = 7

/**
 * The instant that window closes, from the post's own timestamp.
 *
 * Kept to the instant rather than the day. Interpretation is anchored to the
 * post's date, but this drives a rerun: rounding it down to a date would
 * close the window up to a day early on every case, and everything the author
 * said in those hours would be read as if it fell outside.
 */
export function clarificationWindowEnd(postedAt: string): string {
  const closes = new Date(postedAt)
  if (Number.isNaN(closes.getTime())) {
    throw new Error(`Cannot date the clarification window: ${JSON.stringify(postedAt)} is not a timestamp.`)
  }
  closes.setUTCDate(closes.getUTCDate() + CLARIFICATION_WINDOW_DAYS)
  return closes.toISOString()
}

/** How recent a post must be for a new case to open (the rules: one week). */
const MAX_POST_AGE_MS = CLARIFICATION_WINDOW_DAYS * 24 * 60 * 60 * 1000

/**
 * The single refusal covering both reasons this account will not get a case:
 * it opted out, or the case that exists for this post is suppressed.
 *
 * One code and one sentence for both, deliberately. A suppressed case is out
 * of public view, and an error that said so — or that merely differed from
 * the opt-out refusal in its `code`, which ships to the browser — would let
 * anyone holding a post link ask whether a hidden case exists and get a
 * straight answer. The two situations are worth telling apart internally and
 * are not worth telling apart out loud.
 */
export const PARTICIPATION_REFUSAL = {
  code: 'PARTICIPATION_EXCLUDED',
  message: 'No case will be opened for this account under its current participation settings.',
} as const

/**
 * Refuse a post older than the window. Split out because the suppressed-case
 * path has to run this check *before* it refuses, so that a probe carrying an
 * old link cannot tell a hidden case apart from nothing at all.
 *
 * The record exists to hold a claim from before it could be judged, and a
 * years-old post arrives already judged — logging it is retrodiction wearing
 * the record's clothes. The post time comes from the ID itself (see
 * xPostTimestampMs), so refusing costs no billable read. An undecodable time
 * refuses too: it cannot occur for an ID that passed parseXStatusUrl, so
 * reaching it means validation was bypassed, and the safe reading of an
 * unknown post age is not "recent".
 */
function requireRecentPost(tweetId: string): void {
  const postedAt = xPostTimestampMs(tweetId)
  if (postedAt === null || Date.now() - postedAt > MAX_POST_AGE_MS) {
    throw new ConvexError({
      code: 'POST_TOO_OLD',
      message: 'Cases are opened only for posts made within the past week.',
    })
  }
}

/**
 * When a post was made, read out of its own ID.
 *
 * X status IDs are snowflakes: the bits above the low 22 are a millisecond
 * timestamp offset from X's epoch (2010-11-04T01:42:54.657Z). That makes the
 * post time derivable from the URL alone — no billable read, which matters
 * because this feeds a gate that runs on every submission, including the
 * ones it is about to refuse. Pre-snowflake IDs (small integers from 2010
 * and earlier) decode to a moment near the epoch itself, which is exactly
 * right for an age gate: those posts are ancient and should read as such.
 *
 * Returns null for a non-numeric ID. Callers get IDs from parseXStatusUrl,
 * which already guarantees digits, so null here means a caller bypassed
 * validation — but decoding garbage into a fictitious date would be worse
 * than admitting the time is unknown.
 */
export function xPostTimestampMs(tweetId: string): number | null {
  if (!/^\d+$/.test(tweetId)) return null
  return Number((BigInt(tweetId) >> 22n) + 1288834974657n)
}

export interface CreateCaseArgs {
  sourceUrl: string
  /** 'the web form' or 'the X bot' — recorded in the case history. */
  channel: string
  /**
   * The post on X that asked for the review. Recorded as a link and nothing
   * else: the request arrives as someone else's public post, so quoting its
   * text into our record would republish a third party's words on a page
   * about a different person, where the link says the same thing and stays
   * with its author.
   */
  requestUrl?: string
  /** Who asked, for the link's label. */
  submitterHandle?: string
  /**
   * Set only where the source link was built from the post itself rather than
   * typed by the submitter — the bot's webhook path. Everything else opens
   * the case out of public view until the author is checked.
   */
  authorVerified?: boolean
}

/** The single history entry a submission adds, whichever channel it came from. */
function submissionEntry(
  args: CreateCaseArgs,
  title: string,
  detail: string,
): {
  date: string
  title: string
  actor: 'Submitter'
  detail: string
  kind: 'submission'
  links?: Array<{ label: string; url: string }>
  protocolVersion: string
  sealed: false
} {
  return {
    date: nowIso(),
    title,
    actor: 'Submitter',
    detail,
    kind: 'submission',
    sealed: false as const,
    ...(args.requestUrl
      ? {
          links: [
            {
              label: args.submitterHandle
                ? `The request from @${args.submitterHandle}`
                : 'The request on X',
              url: args.requestUrl,
            },
          ],
        }
      : {}),
    protocolVersion: CURRENT_PROTOCOL_VERSION,
  }
}

/**
 * What createCase found or made, not just a case identifier.
 *
 * The two channels owe their submitters different answers to the same
 * outcomes: the bot must word its reply differently for a fresh case, a
 * duplicate still under review, and a duplicate already settled. A bare
 * caseId string forced every caller to re-derive those distinctions with its
 * own reads; returning them from the one place that already knows keeps a
 * single source of truth for what "already on the record" means.
 *
 * No variant describes a suppressed case, because createCase never returns
 * one — it refuses with PARTICIPATION_REFUSAL instead. That is what keeps
 * the guarantee out of each caller's hands: there is no suppressed caseId in
 * this type for a caller to leak by forgetting to check a flag.
 */
export type CreateCaseResult =
  | {
      readonly kind: 'created'
      readonly caseId: string
      /** False while the case waits for its author to be checked. */
      readonly visible: boolean
    }
  | {
      readonly kind: 'existing'
      readonly caseId: string
      /** False once the case is closed, or resolved to anything but 'unresolved'. */
      readonly underReview: boolean
      readonly visible: boolean
    }

/**
 * The single entry point for opening a case, shared by the web mutation and
 * the bot endpoint. Creates the case page immediately — showing only the
 * source link, case identifier, submission date, and status — and schedules
 * the internal model draft, which stays unpublished until a moderator
 * approves it (the rules §4–§5).
 *
 * A second submission for a source post that already has a case does not open
 * a duplicate — but it is not discarded either. Every request to review the
 * statement is appended to that case's history, so the record shows who asked
 * and when rather than only preserving whoever happened to be first.
 *
 * The gates below run in a deliberate order. The dedup check is first, so a
 * repeat request for an existing case is answered from the record no matter
 * how old the post is — the age gate governs *opening* cases, not asking
 * about ones already open. The opt-out gate comes before the age gate
 * because when both would refuse, the answer a person receives should be
 * the participation one: privacy wins over recency.
 *
 * Rate limiting happens at the call site (submissions.ts), keyed by
 * submitter, before this runs. Not yet implemented, per current scope:
 * coordinated-submission controls (many accounts targeting one source).
 */
export async function createCase(ctx: MutationCtx, args: CreateCaseArgs): Promise<CreateCaseResult> {
  // Attribution comes from a validated X status URL, never a raw path
  // segment. Call sites validate too; this is the last line of defense.
  const parsed = parseXStatusUrl(args.sourceUrl)
  if (!parsed) {
    throw new ConvexError({
      code: 'INVALID_URL',
      message: 'A case can only be opened from an X status URL (x.com/<account>/status/<id>).',
    })
  }
  const account = parsed.handle

  const normalizedSourceUrl = normalizeSourceUrl(args.sourceUrl)
  const existing = await ctx.db
    .query('cases')
    .withIndex('by_normalizedSourceUrl', (q) => q.eq('normalizedSourceUrl', normalizedSourceUrl))
    .unique()
  if (existing) {
    // A suppressed case answers as though it were not here at all, and that
    // has to happen before anything else the record knows gets used. Two
    // things follow. The refusal runs the recency gate first, so a probe with
    // an old link gets the same POST_TOO_OLD a link to nothing gets, and the
    // remaining case — a recent link — is answered with the participation
    // refusal, which is the same answer an opted-out account gives, so the
    // reply distinguishes at worst between "no case here" and "not this
    // account", never "there is a hidden case here". And nothing is written:
    // recordFurtherRequest below would append history to a case that is out
    // of public view, on input from someone who cannot see it, without limit.
    if (existing.suppressed === true) {
      requireRecentPost(parsed.tweetId)
      throw new ConvexError(PARTICIPATION_REFUSAL)
    }
    await recordFurtherRequest(ctx, existing, args)
    /**
     * Reported for *every* repeat request, not only the ones that earn a
     * history entry.
     *
     * `recordFurtherRequest` is deliberately quiet: a signed-in web submitter
     * re-pasting the same link with nothing to add writes nothing, because
     * the public record has nothing to gain from "an unnamed someone asked
     * again". That is right for the case page and wrong for whoever runs the
     * site. Repeat requests are the raw material of the coordinated-
     * submission gap this project knows it has — one account opening many
     * cases about one person, or many accounts converging on one — and the
     * signal only exists if the quiet ones are counted too.
     */
    await notify(ctx, {
      event: 'case.resubmitted',
      level: 'info',
      message: `${existing.caseId} — another request via ${args.channel}`,
      caseId: existing.caseId,
      attributes: {
        account: existing.account,
        channel: args.channel,
        submitter: args.submitterHandle,
        request_url: args.requestUrl,
      },
    })
    return {
      kind: 'existing',
      caseId: existing.caseId,
      underReview:
        existing.closure === undefined &&
        (existing.resolution === undefined || existing.resolution === 'unresolved'),
      visible: existing.awaitingAttribution !== true,
    }
  }

  // Opt-out gating (the rules §5): no new case for an account that has
  // opted out. Existing cases are untouched — opting out only stops new
  // ones, and unadopted existing cases are suppressed by the opt-out action
  // itself (authors.ts's completeOptOut), not by this check.
  const accountRow = await ctx.db
    .query('accounts')
    .withIndex('by_handle', (q) => q.eq('handle', account))
    .unique()
  if (accountRow?.participation === 'opted-out') {
    throw new ConvexError(PARTICIPATION_REFUSAL)
  }

  requireRecentPost(parsed.tweetId)

  const caseId = await nextCaseId(ctx)
  const submittedAt = todayIso()

  // A typed link names an account but proves nothing about who wrote the
  // post. Those cases open out of public view and are revealed once the post
  // is read and the author matches, or once a moderator approves them —
  // whichever comes first. Every way the check can fail to run (no model
  // keys, the day's budget spent, X unreachable, reads disabled) leaves the
  // case where it started, which is hidden.
  const awaitingAttribution = args.authorVerified !== true

  const docId = await ctx.db.insert('cases', {
    caseId,
    account,
    title: 'Statement under review',
    sourceUrl: args.sourceUrl,
    normalizedSourceUrl,
    sourceDate: submittedAt,
    submittedAt,
    confirmation: 'awaiting-review',
    awaitingAttribution,
    suppressed: false,
    restoreRequested: false,
    history: await appendHistory(
      ctx,
      caseId,
      [],
      submissionEntry(
        args,
        'Submission received',
        `Submitted via ${args.channel}. A case page was created with the source link, identifier, and status only; an internal draft goes to editorial review next, and nothing substantive is published before a person approves it.`,
      ),
    ),
    protocolVersion: CURRENT_PROTOCOL_VERSION,
  })

  // Recorded on the case so the review queue can say the panel is running
  // rather than showing a bare row for the several minutes it takes.
  const panelJob = await ctx.scheduler.runAfter(0, internal.interpretations.generate, { caseId })
  await ctx.db.patch(docId, { panelJob })

  /**
   * Reported separately from the history entry above, even though a new case
   * always writes one.
   *
   * They answer different questions. The history entry says what was added to
   * the public record; this says a case exists that did not exist before, and
   * carries the facts that decide what happens next — which channel it came
   * in by, whose account it names, and whether it opened out of public view
   * awaiting an attribution check. Anyone watching for "a case just opened"
   * should not have to filter it out of the general run of history entries.
   */
  await notify(ctx, {
    event: 'case.created',
    level: 'info',
    message: `${caseId} opened on @${account} via ${args.channel}`,
    caseId,
    attributes: {
      account,
      channel: args.channel,
      submitter: args.submitterHandle,
      source_url: args.sourceUrl,
      // False means it is live on the site right now; true means it is
      // waiting to be checked and nobody can see it yet.
      awaiting_attribution: awaitingAttribution,
    },
  })
  return { kind: 'created', caseId, visible: !awaitingAttribution }
}

/**
 * A repeat request for a statement already on the record.
 *
 * Recorded whenever the second request carries something the first did not: a
 * link to the post that asked, a named requester, or context. A signed-in web
 * submitter re-pasting the same link with nothing to add is silent — the web
 * form does not name its submitters publicly, so such an entry would say only
 * that an unnamed someone asked again, which is not a fact about the case.
 *
 * The link is deduplicated so a redelivered webhook cannot append the same
 * request twice, and a suppressed case is left alone entirely: it is out of
 * public view, and appending to it would be writing history nobody can read
 * against a record whose subject asked to be out of this.
 */
async function recordFurtherRequest(
  ctx: MutationCtx,
  record: Doc<'cases'>,
  args: CreateCaseArgs,
): Promise<void> {
  if (record.suppressed) return
  const alreadyRecorded =
    args.requestUrl !== undefined &&
    record.history.some((event) => event.links?.some((link) => link.url === args.requestUrl))
  if (alreadyRecorded) return
  if (!args.requestUrl && !args.submitterHandle) return

  await ctx.db.patch(record._id, {
    history: await appendHistory(
      ctx,
      record.caseId,
      record.history,
      submissionEntry(
        args,
        'Another review requested',
        `A further request to review this statement arrived via ${args.channel}. The statement was already on the record, so no second case was opened.`,
      ),
    ),
  })
}
