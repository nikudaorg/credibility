import { ConvexError, v } from 'convex/values'
import { internal } from './_generated/api'
import { mutation, query, type MutationCtx, type QueryCtx } from './_generated/server'
import type { Doc, Id } from './_generated/dataModel'
import { CURRENT_PROTOCOL_VERSION, nowIso } from './lib/cases'
import { SITE_URL } from './lib/site'
import { publishableDiff, publishableListDiff } from './lib/diff'
// The queue's progress line and the rerun guard read the same scheduler
// state the clarification-window sweep does; one implementation, in lib.
import { panelInFlight, panelJobStatus as panelJob } from './lib/panel'
import {
  confirmationState,
  draftMetaRecord,
  draftRecord,
  noPredictionRecord,
  panelRunDoc,
  resolutionState,
  wordingStrength,
} from './schema'
import { appendHistory } from './lib/observe'

/**
 * Moderation surface. Moderators are identified by Clerk user id via the
 * MODERATOR_USER_IDS deployment env var (comma-separated `user_…` ids).
 *
 * Everything the panel produces lands here and nowhere else. The one property
 * this file exists to guarantee is that no model output reaches a public field
 * without a person's explicit act — and, since that person is the author of
 * record for whatever gets published, that they can correct it first rather
 * than choosing between approving text they disagree with and discarding it.
 */

/**
 * Who may moderate, decided by the one identifier its owner cannot change.
 *
 * The allowlist holds Clerk user ids (`user_…`), read from the JWT's `sub`.
 * It used to hold X handles, and a handle is not an identity: X lets anyone
 * rename an account and lets anyone else register the freed name, so a
 * moderator renaming themselves handed moderator powers — approving
 * interpretations, deciding resolutions, reading every unpublished draft and
 * suppressed case — to whoever claimed the old handle next. Nothing in the
 * app could see that happen, because from here the two accounts are the same
 * string. A Clerk user id survives the rename and is not transferable, so the
 * moderator keeps access and the stranger never gains it.
 *
 * (Whether Clerk itself lets a signed-in user edit their username is a
 * separate dashboard setting, and worth turning off: authorship checks still
 * compare handles, so an editable username would let someone claim another
 * person's authorship even though it can no longer reach moderation.)
 *
 * Authorization uses the id; the label is only ever a display string — the
 * moderator's handle as it reads right now, for history entries and the
 * opt-out link's `createdBy`. It is deliberately not what grants anything.
 */
async function moderatorIdentity(ctx: QueryCtx): Promise<{ id: string; label: string } | null> {
  const identity = await ctx.auth.getUserIdentity()
  if (!identity) return null
  const allowed = (process.env.MODERATOR_USER_IDS ?? '')
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean)
  if (!allowed.includes(identity.subject)) return null
  const handle = identity.nickname ?? identity.preferredUsername
  return {
    id: identity.subject,
    label: handle ? handle.replace(/^@/, '').toLowerCase() : identity.subject,
  }
}

async function moderatorHandle(ctx: QueryCtx): Promise<string | null> {
  return (await moderatorIdentity(ctx))?.label ?? null
}

/**
 * The signed-in caller's own Clerk user id, for putting in
 * MODERATOR_USER_IDS.
 *
 * Moderation fails closed and is keyed on an id that appears nowhere in the
 * product — not on a profile, not in the `users` table unless that person has
 * already *done* something (moderation reads auth directly and provisions
 * nothing). So the first moderator on a fresh deployment, and every
 * co-moderator after, had no way to learn their own id without opening the
 * Clerk dashboard. This closes that loop.
 *
 * It discloses nothing: a caller learns only their own identity, which they
 * already are, and it grants nothing by itself — the id still has to be added
 * to the deployment variable by someone with access to it. It deliberately
 * does not reveal whether the variable is set or what is in it.
 */
export const myUserId = query({
  args: {},
  returns: v.union(v.string(), v.null()),
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity()
    return identity?.subject ?? null
  },
})

async function requireModerator(ctx: MutationCtx): Promise<string> {
  const handle = await moderatorHandle(ctx)
  if (!handle) {
    throw new ConvexError({ code: 'FORBIDDEN', message: 'Moderator access required.' })
  }
  return handle
}

function today(): string {
  return new Date().toISOString().slice(0, 10)
}

type ReviewedField = 'title' | 'interpretation' | 'criteria' | 'deadline' | 'wording-strength'

const FIELD_NAMES: Record<ReviewedField, string> = {
  title: 'the summary line',
  interpretation: 'the interpretation',
  criteria: 'the resolution criteria',
  deadline: 'the deadline',
  'wording-strength': 'the strength-of-wording classification',
}

/** "the deadline", "the interpretation and the deadline", "a, b, and c". */
function listFields(fields: ReviewedField[]): string {
  const names = fields.map((field) => FIELD_NAMES[field])
  if (names.length <= 1) return names.join('')
  if (names.length === 2) return `${names[0]} and ${names[1]}`
  return `${names.slice(0, -1).join(', ')}, and ${names[names.length - 1]}`
}

function addDays(days: number): string {
  return new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
}

/** 24 random bytes, hex-encoded — plenty of entropy for a one-time link. */
function randomToken(): string {
  const bytes = new Uint8Array(24)
  crypto.getRandomValues(bytes)
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

async function mustGetCase(ctx: MutationCtx, caseId: string): Promise<Doc<'cases'>> {
  const record = await ctx.db
    .query('cases')
    .withIndex('by_caseId', (q) => q.eq('caseId', caseId))
    .unique()
  if (!record) throw new ConvexError({ code: 'NOT_FOUND', message: `No case ${caseId}.` })
  return record
}

/** The most recent panel run of a kind for a case — what the reviewer is looking at. */
async function latestRun(
  ctx: QueryCtx,
  caseId: string,
  kind: 'interpretation' | 'resolution',
): Promise<Doc<'panelRuns'> | null> {
  const runs = await ctx.db
    .query('panelRuns')
    .withIndex('by_caseId', (q) => q.eq('caseId', caseId))
    .collect()
  const matching = runs.filter((run) => run.kind === kind)
  return matching.length > 0 ? matching[matching.length - 1] : null
}

async function markRunOutcome(
  ctx: MutationCtx,
  runId: Id<'panelRuns'> | undefined,
  outcome: Doc<'panelRuns'>['outcome'],
): Promise<void> {
  if (!runId) return
  await ctx.db.patch(runId, { outcome, outcomeAt: today() })
}

/* --- Panel runs in flight -------------------------------------------------- */

/**
 * What a scheduled panel run is doing right now, for the queue's progress
 * line — `lib/panel.ts` reads it off the scheduler.
 *
 * A reactive read, so the line appears and clears itself without the
 * moderator refreshing. Only the three states a moderator can act on are
 * surfaced: a finished run has already replaced this with its result, and a
 * line saying "succeeded" next to the output is noise.
 */
const panelJobStatus = v.object({
  state: v.union(v.literal('queued'), v.literal('running'), v.literal('failed')),
  /** When the run was scheduled, epoch ms — the queue shows how long it has been. */
  startedAt: v.number(),
  /** The scheduler's own error text, on a run that threw. */
  error: v.optional(v.string()),
})

/* --- Shapes the moderator surfaces return --------------------------------- */

/**
 * Spelled out rather than left as `v.any()`. These are the shapes the admin
 * page renders, and an untyped payload there means a field can be renamed in
 * the pipeline and silently stop appearing in the review UI — which, on the
 * surface whose whole job is letting a person check the panel's work, is the
 * worst place to lose a compiler error.
 */
const panelOrNull = v.union(panelRunDoc, v.null())

const caseFileItem = v.object({
  caseId: v.string(),
  title: v.string(),
  account: v.string(),
  sourceUrl: v.string(),
  sourceDate: v.string(),
  confirmation: confirmationState,
  resolution: v.optional(resolutionState),
  deadline: v.optional(v.string()),
  reviewDate: v.optional(v.string()),
  suppressed: v.optional(v.boolean()),
  suppressedReason: v.optional(
    v.union(
      v.literal('moderator'),
      v.literal('opt-out'),
      v.literal('compliance'),
      v.literal('misattributed'),
    ),
  ),
  /** Waiting on the check that the named account wrote the post. */
  awaitingAttribution: v.optional(v.boolean()),
  restoreRequested: v.optional(v.boolean()),
  hasInterpretation: v.boolean(),
  draft: v.optional(draftRecord),
  noPrediction: v.optional(noPredictionRecord),
  closure: v.optional(v.object({ date: v.string(), basis: v.string() })),
  draftMeta: v.optional(draftMetaRecord),
  submittedAt: v.string(),
  panel: panelOrNull,
  /** Present only while a panel run is queued, executing, or has failed. */
  job: v.optional(panelJobStatus),
  /**
   * Wording a withdrawal stranded: present only on a case left with nothing to
   * publish from by the old destructive withdraw. See restoreWithdrawn.
   */
  strandedWording: v.optional(v.object({ date: v.string(), interpretation: v.string() })),
})

/**
 * A case the old withdraw emptied: no draft, no published interpretation, no
 * closure, but wording sitting in `revisions`.
 *
 * Withdrawing used to clear the draft and the published fields together, which
 * left the case with nothing for the approval form to render and no way back
 * to publication except a fresh panel run. Withdrawal no longer does that, but
 * cases already in the state need a way out that isn't paying to re-derive
 * text the record still holds verbatim.
 */
function strandedRevision(record: Doc<'cases'>) {
  if (record.draft || record.interpretation || record.closure) return undefined
  const revisions = record.revisions ?? []
  const last = revisions[revisions.length - 1]
  return last ? { date: last.date, interpretation: last.interpretation } : undefined
}

const resolutionQueueItem = v.object({
  _id: v.id('resolutionRequests'),
  caseId: v.string(),
  submittedBy: v.string(),
  trigger: v.union(v.literal('evidence'), v.literal('review'), v.literal('deadline')),
  proposedResolution: resolutionState,
  evidenceUrls: v.array(v.string()),
  explanation: v.string(),
  submittedAt: v.string(),
  status: v.string(),
  triage: v.optional(
    v.object({
      onTopic: v.boolean(),
      checkable: v.boolean(),
      duplicate: v.boolean(),
      notes: v.string(),
      model: v.string(),
    }),
  ),
  panel: panelOrNull,
  caseDeadline: v.optional(v.string()),
  caseReviewDate: v.optional(v.string()),
  caseInterpretation: v.optional(v.string()),
  caseCriteria: v.optional(v.array(v.string())),
})

/** Percentages are null where the denominator is zero — not zero, which reads as a real result. */
const percentOrNull = v.union(v.number(), v.null())

const metricsShape = v.object({
  interpretationRuns: v.number(),
  researcherAgreementRate: percentOrNull,
  noPredictionRate: percentOrNull,
  humanAcceptanceRate: percentOrNull,
  editRate: percentOrNull,
  resolutionRuns: v.number(),
  resolutionAcceptanceRate: percentOrNull,
  resolutionEditRate: percentOrNull,
  searchesPerRun: percentOrNull,
  runsWithNoLiveSearch: v.number(),
  totalCostUsd: v.number(),
  costPerInterpretationUsd: percentOrNull,
  costPerResolutionUsd: percentOrNull,
})

/* --- The review queue ----------------------------------------------------- */

/**
 * The review queue, as a case file rather than a verdict.
 *
 * The reviewer is shown both researchers' reports, what context changed each
 * reading, where they disagreed, and what the synthesizer made of it —
 * because a recommendation with no visible disagreement reads as consensus,
 * and this panel is specifically built so that disagreement is information.
 * Cases the panel found nothing in are included rather than filtered out: the
 * queue's value is the distinction between "someone looked and there is
 * nothing here" and "nobody has looked yet".
 */
export const listCases = query({
  args: {},
  returns: v.union(v.null(), v.array(caseFileItem)),
  handler: async (ctx) => {
    if ((await moderatorHandle(ctx)) === null) return null
    const cases = await ctx.db.query('cases').take(200)
    const sorted = cases.sort((a, b) => b.submittedAt.localeCompare(a.submittedAt))
    return await Promise.all(
      sorted.map(async (record) => ({
        caseId: record.caseId,
        title: record.title,
        account: record.account,
        sourceUrl: record.sourceUrl,
        sourceDate: record.sourceDate,
        confirmation: record.confirmation,
        resolution: record.resolution,
        deadline: record.deadline,
        reviewDate: record.reviewDate,
        suppressed: record.suppressed,
        suppressedReason: record.suppressedReason,
        awaitingAttribution: record.awaitingAttribution,
        restoreRequested: record.restoreRequested,
        hasInterpretation: Boolean(record.interpretation),
        draft: record.draft,
        /**
         * A panel run that found nothing recordable. Surfaced rather than
         * dropped: on an open submission channel this is the most common
         * result, and a finding nobody can see is a finding nobody can check.
         */
        noPrediction: record.noPrediction,
        closure: record.closure,
        draftMeta: record.draftMeta,
        submittedAt: record.submittedAt,
        panel: await latestRun(ctx, record.caseId, 'interpretation'),
        job: await panelJob(ctx, record.panelJob),
        strandedWording: strandedRevision(record),
      })),
    )
  },
})

/**
 * Rerun the whole panel for a case, refetching the post context.
 *
 * This returns as soon as the run is *scheduled*, which is seconds; the run
 * itself takes minutes. So the job handle is written to the case, and the
 * queue reads its live state — that progress line is the only thing telling
 * the moderator the click did anything at all.
 */
export const rerunDraft = mutation({
  args: { caseId: v.string() },
  returns: v.null(),
  handler: async (ctx, { caseId }) => {
    await requireModerator(ctx)
    const record = await mustGetCase(ctx, caseId)
    // Two panels writing one case's draft is a race whose loser's cost buys
    // nothing. Before the progress line existed this was easy to trigger by
    // clicking again, since nothing said the first run had started.
    if (await panelInFlight(ctx, record.panelJob)) {
      throw new ConvexError({
        code: 'BAD_STATE',
        message: 'A panel run for this case is already in flight. Wait for it to finish.',
      })
    }
    const job = await ctx.scheduler.runAfter(0, internal.interpretations.generate, {
      caseId,
      rerun: 'moderator',
    })
    await ctx.db.patch(record._id, {
      panelJob: job,
      // Rerunning reopens a closed case. Leaving the closure would leave
      // "closed — nothing recordable here" on a page about to hold a draft.
      closure: undefined,
    })
    return null
  },
})

/**
 * The human-approval gate (the rules, "Review before publication"): publish
 * the interpretation.
 *
 * This is the only path by which an interpretation, criteria, deadline, or
 * wording assessment becomes public — and the moderator can amend any of them
 * on the way through. That matters beyond convenience: the protocol says a
 * person reviewed and approved this text, and a gate whose only options are
 * accept-verbatim or discard makes that person a rubber stamp on model
 * output.
 *
 * So what the reviewer did to the draft is published, field by field, on the
 * case itself — not merely counted on the panel run. The draft stays
 * unpublished, because it is a reading nobody approved; the list of parts
 * that were changed does not, because it is the only thing that lets a reader
 * outside tell an amendment from a rubber stamp.
 */
export const approveDraft = mutation({
  args: {
    caseId: v.string(),
    title: v.optional(v.string()),
    interpretation: v.optional(v.string()),
    criteria: v.optional(v.array(v.string())),
    deadline: v.optional(v.string()),
    wordingStrength: v.optional(wordingStrength),
    /** Optional next-review date; defaults to what the panel proposed. */
    reviewDate: v.optional(v.string()),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    await requireModerator(ctx)
    const record = await mustGetCase(ctx, args.caseId)
    // The draft is the thing being approved, so its presence is the whole
    // precondition. It used to also require `awaiting-review`, which was the
    // same test by another route while every rerun blanked the case — but a
    // rerun on a published case now leaves the published reading up, and a
    // gate keyed on that state would have refused to publish the redraft it
    // exists to review.
    if (!record.draft) {
      throw new ConvexError({ code: 'BAD_STATE', message: 'No internal draft awaiting review here.' })
    }
    const draft = record.draft

    const title = args.title?.trim() || draft.title
    const interpretation = args.interpretation?.trim() || draft.interpretation
    const criteria = (args.criteria ?? draft.criteria).map((c) => c.trim()).filter(Boolean)
    const deadline = args.deadline?.trim() || draft.deadline
    const strength = args.wordingStrength ?? draft.wordingStrength

    if (interpretation.length === 0) {
      throw new ConvexError({ code: 'INVALID', message: 'An interpretation is required.' })
    }
    if (criteria.length === 0) {
      throw new ConvexError({ code: 'INVALID', message: 'At least one resolution criterion is required.' })
    }
    // A published case with no deadline cannot be resolved against anything:
    // the criteria say what counts, the deadline says by when, and without it
    // the record is an open-ended claim nobody can ever close.
    if (!deadline || !/^\d{4}-\d{2}-\d{2}$/.test(deadline)) {
      throw new ConvexError({
        code: 'INVALID',
        message: 'A deadline (YYYY-MM-DD) is required to publish a case.',
      })
    }

    // Compared trimmed against trimmed. The published values above are
    // trimmed; the draft's are whatever the model emitted, and trailing
    // whitespace in generated JSON is routine. Comparing the two directly
    // would publish "amended by review" over a difference no one made.
    const draftCriteria = draft.criteria.map((c) => c.trim()).filter(Boolean)
    const changed: ReviewedField[] = []
    if (title !== draft.title.trim()) changed.push('title')
    if (interpretation !== draft.interpretation.trim()) changed.push('interpretation')
    if (
      criteria.length !== draftCriteria.length ||
      criteria.some((c, i) => c !== draftCriteria[i])
    ) {
      changed.push('criteria')
    }
    if (deadline !== draft.deadline?.trim()) changed.push('deadline')
    if (strength !== draft.wordingStrength) changed.push('wording-strength')
    const edited = changed.length > 0

    /**
     * The diff, computed here because this is the only moment both texts
     * exist: the draft is discarded on the next line but one, and it is never
     * restored. What is stored is the published side only — see lib/diff.ts.
     */
    const reviewEdit = {
      changed,
      reviewedAt: today(),
      ...(changed.includes('title')
        ? { titleDiff: publishableDiff(draft.title, title) }
        : {}),
      ...(changed.includes('interpretation')
        ? { interpretationDiff: publishableDiff(draft.interpretation, interpretation) }
        : {}),
      ...(changed.includes('criteria')
        ? { criteriaDiff: publishableListDiff(draftCriteria, criteria) }
        : {}),
      ...(changed.includes('deadline') && draft.deadline ? { deadlineFrom: draft.deadline.trim() } : {}),
      ...(changed.includes('wording-strength') && draft.wordingStrength
        ? { wordingStrengthFrom: draft.wordingStrength }
        : {}),
    }

    const reviewDate = args.reviewDate?.trim() || record.reviewDate || addDays(14)

    const run = await latestRun(ctx, args.caseId, 'interpretation')
    await markRunOutcome(ctx, run?._id, edited ? 'approved-edited' : 'approved-verbatim')

    const reviewed =
      'A person reviewed the source post, its immediate context, the attribution, the criteria, and the deadline'
    const whatChanged = edited
      ? `${reviewed}, and published the interpretation after changing ${listFields(changed)}. The change itself is on the case page: what review added is marked in the text, and where it cut is marked without reproducing what was removed.`
      : `${reviewed}, and published the interpretation with no changes to the drafted wording.`

    /**
     * Publishing over a reading that was already published keeps the old one.
     *
     * This path used to be a moderator's deliberate rerun and nothing else,
     * and a moderator redoing a reading would normally withdraw it first —
     * which is where the superseded wording got recorded. It is now also the
     * ordinary end of the reread that follows the author's clarification
     * window, so it happens on cases nobody doubted, and a published record
     * that can be replaced without a trace of what it said is exactly what
     * `revisions` exists to prevent.
     *
     * Identical wording is not a revision: an unchanged reread republishes
     * the same text, and a page listing it as superseded by itself would be
     * noise standing where a real change should be visible.
     */
    const supersedes = Boolean(
      record.interpretation && record.interpretation.trim() !== interpretation,
    )
    const revisions = supersedes
      ? [
          ...(record.revisions ?? []),
          {
            date: today(),
            interpretation: record.interpretation!,
            criteria: record.criteria ?? [],
            deadline: record.deadline,
            wordingStrength: record.wordingStrength,
            supersededBecause: 'Replaced by a reading approved on a later review.',
          },
        ]
      : record.revisions

    await ctx.db.patch(record._id, {
      title,
      revisions,
      interpretation,
      criteria,
      deadline,
      reviewDate,
      wordingStrength: strength,
      draftMeta: draft.draftMeta,
      reviewEdit,
      draft: undefined,
      noPrediction: undefined,
      // Attribution is one of the things this review covers, so approving is
      // the other way — besides X confirming the author — that a case opened
      // from a typed link becomes visible.
      //
      // `false`, never `undefined`: this flag is a required field, and in a
      // patch `undefined` deletes rather than clears, which the schema then
      // refuses. Same at every other site that turns one of these off.
      awaitingAttribution: false,
      publishedAt: record.publishedAt ?? today(),
      resolution: record.resolution ?? 'unresolved',
      confirmation: 'unconfirmed',
      history: await appendHistory(ctx, record.caseId, record.history, {
        date: nowIso(),
        title: edited
          ? 'Interpretation reviewed, amended, and published'
          : 'Interpretation reviewed, approved, and published',
        actor: 'Moderator' as const,
        detail: `${whatChanged}${
          supersedes ? ' The reading published before this one stays on the case, marked as superseded.' : ''
        } The author can confirm the wording, reject it, or comment on it.`,
        kind: 'publication' as const,
        links: [
          {
            label: 'The program the models were run under',
            url: `/cases/${args.caseId}/procedure`
          }
        ],
        protocolVersion: CURRENT_PROTOCOL_VERSION,
        sealed: false,
      }),
    });
    return null
  },
})

/**
 * Keep the published reading and discard the redraft.
 *
 * The other half of reviewing a rerun, and it only became necessary when the
 * reread after the author's clarification window made rerunning routine: most
 * of those rereads find what the first panel found, and "the published
 * wording still stands" needs to be an act a moderator can take. Without it
 * the draft sits on a published case forever, the queue's overdue alert fires
 * on it, and the only ways out are republishing text nobody wanted changed or
 * withdrawing a reading nobody found wrong.
 *
 * Recorded rather than silent, in the case history and on the run itself
 * (`declined`, which is what keeps the panel's acceptance rate honest). A
 * person compared two readings and chose one; that is the same kind of act as
 * approving, and the page should say it happened. What it does not do is
 * reproduce the discarded wording — an unpublished model draft about someone
 * stays unpublished, whichever way the decision went.
 */
export const declineRedraft = mutation({
  args: { caseId: v.string() },
  returns: v.null(),
  handler: async (ctx, { caseId }) => {
    await requireModerator(ctx)
    const record = await mustGetCase(ctx, caseId)
    if (!record.interpretation) {
      throw new ConvexError({
        code: 'BAD_STATE',
        message: 'This case has no published interpretation to keep.',
      })
    }
    if (!record.draft && !record.noPrediction) {
      throw new ConvexError({
        code: 'BAD_STATE',
        message: 'There is no panel result waiting on this case.',
      })
    }
    const run = await latestRun(ctx, caseId, 'interpretation')
    await markRunOutcome(ctx, run?._id, 'declined')

    await ctx.db.patch(record._id, {
      draft: undefined,
      noPrediction: undefined,
      history: await appendHistory(ctx, record.caseId, record.history, {
        date: nowIso(),
        title: 'Panel rerun reviewed — the published interpretation stands',
        actor: 'Moderator' as const,
        detail:
          'A person read the panel’s later draft against the interpretation published here and kept the published wording. Nothing on this page changed, and the draft is not published or reproduced.',
        kind: 'review' as const,
        protocolVersion: CURRENT_PROTOCOL_VERSION,
        sealed: false,
      }),
    })
    return null
  },
})

/**
 * Confirm the panel's finding that there is no prediction to record.
 *
 * Closing the case explicitly rather than leaving it in the queue: the
 * distinction between "a person looked and there is nothing here" and "nobody
 * has looked yet" is the whole value of the queue, and a no-prediction case
 * with no terminal state erases it.
 */
export const confirmNoPrediction = mutation({
  args: { caseId: v.string(), basis: v.string() },
  returns: v.null(),
  handler: async (ctx, { caseId, basis }) => {
    await requireModerator(ctx)
    const record = await mustGetCase(ctx, caseId)
    if (record.interpretation) {
      throw new ConvexError({
        code: 'BAD_STATE',
        message: 'This case has a published interpretation; withdraw it first.',
      })
    }
    const trimmed = basis.trim()
    if (trimmed.length === 0) {
      throw new ConvexError({ code: 'INVALID', message: 'A basis for the decision is required.' })
    }
    const run = await latestRun(ctx, caseId, 'interpretation')
    await markRunOutcome(ctx, run?._id, 'no-prediction-confirmed')

    // Whether the moderator wrote this or accepted the panel's wording, on
    // the same terms as an interpretation's reviewEdit. The close form is
    // prefilled with the panel's own explanation, which makes accepting it
    // the path of least resistance — so the record has to say which happened,
    // or the disclosure the prefill costs us is never paid back.
    const proposed = record.noPrediction?.explanation.trim()
    const ownWords = proposed !== undefined && trimmed !== proposed
    const provenance =
      proposed === undefined
        ? ''
        : ownWords
          ? ' The basis is the moderator’s own wording, not the panel’s.'
          : ' The moderator reviewed the panel’s explanation and adopted it as the basis unchanged.'

    await ctx.db.patch(record._id, {
      draft: undefined,
      // Cleared so the case leaves the queue; the reason survives in the
      // closure below, which is public, and in the history entry.
      noPrediction: undefined,
      reviewDate: undefined,
      // Same as approveDraft: a moderator has now looked at this case.
      awaitingAttribution: false,
      closure: { date: today(), basis: trimmed },
      history: await appendHistory(ctx, record.caseId, record.history, {
        date: nowIso(),
        title: 'Closed — no recordable prediction',
        actor: 'Moderator' as const,
        detail: `${trimmed}${provenance} The case page continues to show the source link and status only; no interpretation was ever published.`,
        kind: 'publication' as const,
        protocolVersion: CURRENT_PROTOCOL_VERSION,
        sealed: false,
      }),
    })
    return null
  },
})

/**
 * Take a published interpretation off the public page and return it to review.
 *
 * The wording goes back into the draft slot rather than being erased, and that
 * is the whole point of the action: withdrawing used to clear the published
 * fields *and* the draft, which left the case with nothing for the approval
 * form to render — no draft, no interpretation, no closure — so the only route
 * back to publication was a fresh billable panel run, while the exact wording
 * that had just been withdrawn sat unreachable in `revisions`. A retraction
 * should not cost a re-derivation.
 *
 * Nothing about the review gate is loosened by this. Republishing goes through
 * approveDraft exactly as a model draft does: the text is unpublished while it
 * sits here, a person has to approve it again, and what they changed on the
 * way through is recorded. The superseded wording is still written to
 * `revisions`, because a published record is never silently replaced.
 *
 * Only offered for a published interpretation. For a draft nobody published,
 * "return it to the review form" is where it already is; rejecting one is what
 * rerunning the panel and closing the case are for.
 */
export const withdrawDraft = mutation({
  args: { caseId: v.string() },
  returns: v.null(),
  handler: async (ctx, { caseId }) => {
    await requireModerator(ctx)
    const record = await mustGetCase(ctx, caseId)
    if (!record.interpretation) {
      throw new ConvexError({
        code: 'BAD_STATE',
        message: 'There is no published interpretation on this case to withdraw.',
      })
    }
    const run = await latestRun(ctx, caseId, 'interpretation')
    await markRunOutcome(ctx, run?._id, 'withdrawn')

    // A published interpretation being withdrawn is kept, not erased: the
    // record of what was published is part of the record.
    const revisions = [
      ...(record.revisions ?? []),
      {
        date: today(),
        interpretation: record.interpretation,
        criteria: record.criteria ?? [],
        deadline: record.deadline,
        wordingStrength: record.wordingStrength,
        supersededBecause: 'Withdrawn on review.',
      },
    ]

    /**
     * A draft already waiting is a newer proposal than the text being pulled
     * down, so it wins. Overwriting it with the withdrawn wording would
     * discard the panel run that produced it.
     */
    const draft = record.draft ?? {
      title: record.title,
      interpretation: record.interpretation,
      criteria: record.criteria ?? [],
      deadline: record.deadline,
      wordingStrength: record.wordingStrength,
      // The models that produced this wording in the first place. Carried
      // across so the queue keeps attributing it to them rather than to
      // nothing — review amended their work, it did not replace it.
      draftMeta: record.draftMeta ?? { models: [], aggregatedBy: 'not recorded' },
    }

    await ctx.db.patch(record._id, {
      title: 'Statement under review',
      draft,
      noPrediction: undefined,
      interpretation: undefined,
      criteria: undefined,
      deadline: undefined,
      reviewDate: undefined,
      wordingStrength: undefined,
      resolution: undefined,
      publishedAt: undefined,
      draftMeta: undefined,
      reviewEdit: undefined,
      revisions,
      confirmation: 'awaiting-review',
      history: await appendHistory(ctx, record.caseId, record.history, {
        date: nowIso(),
        title: 'Interpretation withdrawn',
        actor: 'Moderator' as const,
        detail:
          'Review withdrew the interpretation; the case page returns to source link and status only. The withdrawn wording is retained in the case history and is held for review, so it can be amended and published again without a new panel — or the panel can be rerun, or the case closed.',
        kind: 'publication' as const,
        protocolVersion: CURRENT_PROTOCOL_VERSION,
        sealed: false,
      }),
    })
    return null
  },
})

/**
 * Pull stranded wording back into the review form.
 *
 * Recovery for cases emptied by the old withdraw, which cleared the draft and
 * the published fields together and left no way back to publication but a
 * fresh panel run. The wording it took down is still in `revisions` verbatim,
 * so re-deriving it from the models would be paying for a worse copy of
 * something the record already holds.
 *
 * Restores to the draft slot, never straight to the public fields: this is a
 * moderator retrieving text for review, and it becomes public only when
 * someone approves it through the same gate as everything else.
 */
export const restoreWithdrawn = mutation({
  args: { caseId: v.string() },
  returns: v.null(),
  handler: async (ctx, { caseId }) => {
    await requireModerator(ctx)
    const record = await mustGetCase(ctx, caseId)
    const stranded = strandedRevision(record)
    if (!stranded) {
      throw new ConvexError({
        code: 'BAD_STATE',
        message:
          'This case has no stranded wording — it already holds a draft, a published interpretation, or a closure.',
      })
    }
    const revisions = record.revisions ?? []
    const last = revisions[revisions.length - 1]

    await ctx.db.patch(record._id, {
      draft: {
        title: record.title,
        interpretation: last.interpretation,
        criteria: last.criteria,
        deadline: last.deadline,
        wordingStrength: last.wordingStrength,
        // A revision carries no model attribution, and the withdrawal that
        // created it erased the case's. Saying so beats inventing it.
        draftMeta: { models: [], aggregatedBy: 'not recorded' },
      },
      confirmation: 'awaiting-review',
      history: await appendHistory(ctx, record.caseId, record.history, {
        date: nowIso(),
        title: 'Withdrawn wording returned to review',
        actor: 'Moderator' as const,
        detail: `The wording withdrawn on ${last.date} was retrieved from the case history and is held for review again. It stays unpublished until a person approves it, and it remains listed as superseded until then.`,
        kind: 'draft' as const,
        protocolVersion: CURRENT_PROTOCOL_VERSION,
        sealed: false,
      }),
    })
    return null
  },
})

/**
 * Issue a one-time opt-out link scoped to a single handle, following a
 * request received at the permanent contact address (the rules, "The
 * author's rights and objections") —
 * deliberately not a direct "opt this account out" moderator action.
 * Identity verification doesn't happen by a moderator taking a requester's
 * word for it: the link only works if someone actually signs in as that
 * exact X account and follows it (authors.completeOptOut). The moderator
 * step still adds the friction that keeps this from being a single click
 * for anyone; the link adds the verification a moderator can't reliably do
 * over email.
 */
export const createOptOutLink = mutation({
  args: { handle: v.string() },
  returns: v.object({ url: v.string(), expiresAt: v.string() }),
  handler: async (ctx, { handle }) => {
    const moderator = await requireModerator(ctx)
    const normalizedHandle = handle.trim().replace(/^@/, '').toLowerCase()
    if (!normalizedHandle) {
      throw new ConvexError({ code: 'INVALID', message: 'A handle is required.' })
    }
    const token = randomToken()
    const expiresAt = addDays(7)
    await ctx.db.insert('optOutLinks', {
      token,
      handle: normalizedHandle,
      createdBy: moderator,
      expiresAt,
    })
    return { url: `${SITE_URL}/opt-out/${token}`, expiresAt }
  },
})

/* --- Resolution ----------------------------------------------------------- */

/** Resolution reviews awaiting a moderator decision (the rules, "How a case resolves"). */
export const listResolutionRequests = query({
  args: {},
  returns: v.union(v.null(), v.array(resolutionQueueItem)),
  handler: async (ctx) => {
    if ((await moderatorHandle(ctx)) === null) return null
    const requests = await ctx.db.query('resolutionRequests').take(200)
    const open = requests
      .filter((r) => r.status === 'pending' || r.status === 'reviewed')
      .sort((a, b) => b.submittedAt.localeCompare(a.submittedAt))
    return await Promise.all(
      open.map(async (request) => {
        const runs = await ctx.db
          .query('panelRuns')
          .withIndex('by_requestId', (q) => q.eq('requestId', request._id))
          .collect()
        const record = await ctx.db
          .query('cases')
          .withIndex('by_caseId', (q) => q.eq('caseId', request.caseId))
          .unique()
        return {
          _id: request._id,
          caseId: request.caseId,
          submittedBy: request.submittedBy,
          trigger: request.trigger ?? 'evidence',
          proposedResolution: request.proposedResolution,
          evidenceUrls: request.evidenceUrls,
          explanation: request.explanation,
          submittedAt: request.submittedAt,
          status: request.status,
          triage: request.triage,
          /** Legacy single-model stages, still rendered for rows that have them. */
              panel: runs.length > 0 ? runs[runs.length - 1] : null,
          caseDeadline: record?.deadline,
          caseReviewDate: record?.reviewDate,
          caseInterpretation: record?.interpretation,
          caseCriteria: record?.criteria,
        }
      }),
    )
  },
})

type EvidenceItem = {
  title: string
  source: string
  url?: string
  date: string
  origin: 'submitted' | 'independent-search' | 'moderator'
}

function evidenceKey(item: { url?: string; title: string }): string {
  return (item.url ?? item.title).toLowerCase()
}

function dedupeInto(existing: EvidenceItem[], additions: EvidenceItem[]): EvidenceItem[] {
  const seen = new Set(existing.map(evidenceKey))
  const fresh = additions.filter((item) => {
    const key = evidenceKey(item)
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
  return [...existing, ...fresh]
}

/**
 * How an outcome reads in prose. Covers the legacy stored vocabulary and the
 * one verdict the panel can return that is not a resolution state, because
 * history entries quote both sides of a decision — what the panel proposed as
 * well as what the moderator recorded — and neither side should surface a raw
 * enum value on a public page.
 */
function outcomeLabel(state: string): string {
  switch (state) {
    case 'fulfilled':
    case 'criteria-met':
      return 'criteria met'
    case 'falsified':
    case 'criteria-not-met':
      return 'criteria not met'
    case 'not-yet-resolvable':
      return 'not yet resolvable'
    default:
      return state
  }
}

/**
 * The human decision. Never automatic — see the rules, "How a case resolves".
 *
 * Note what `reschedule` does and does not do. It moves the case's *review*
 * date, which is when we look again. It does not touch the deadline, which is
 * part of the prediction: silently moving that would retroactively widen the
 * window the author was held to, so the published deadline is fixed from
 * publication and the only way it changes is by withdrawing and republishing
 * the interpretation, which is recorded as a revision.
 */
export const decideResolution = mutation({
  args: {
    requestId: v.id('resolutionRequests'),
    decision: v.union(
      v.literal('criteria-met'),
      v.literal('criteria-not-met'),
      v.literal('inconclusive'),
      v.literal('reject'),
      v.literal('reschedule'),
    ),
    basis: v.string(),
    /** Required when decision is 'reschedule': the next review date, YYYY-MM-DD. */
    newReviewDate: v.optional(v.string()),
  },
  returns: v.null(),
  handler: async (ctx, { requestId, decision, basis, newReviewDate }) => {
    await requireModerator(ctx)
    const request = await ctx.db.get(requestId)
    if (!request) throw new ConvexError({ code: 'NOT_FOUND', message: 'No such resolution request.' })
    if (request.status !== 'pending' && request.status !== 'reviewed') {
      throw new ConvexError({ code: 'BAD_STATE', message: 'This request has already been decided.' })
    }
    const record = await mustGetCase(ctx, request.caseId)
    const trimmedBasis = basis.trim()
    if (trimmedBasis.length === 0) {
      throw new ConvexError({ code: 'INVALID', message: 'A basis for the decision is required.' })
    }

    const runs = await ctx.db
      .query('panelRuns')
      .withIndex('by_requestId', (q) => q.eq('requestId', requestId))
      .collect()
    const run = runs.length > 0 ? runs[runs.length - 1] : null
    const proposal = run?.resolutionSynthesis

    /**
     * What the panel proposed, stated up front on every decision path — the
     * declining ones included. Declining and rescheduling do not publish the
     * panel's verdict anywhere else, so without this line a moderator could
     * quietly set aside a proposed outcome and the public record would read
     * as though there had been nothing to set aside. Stated flat, with no
     * comment on who was right: the disagreement is the disclosure.
     */
    const panelNote = proposal
      ? `The review panel proposed ${outcomeLabel(proposal.verdict)}. `
      : ''

    if (decision === 'reject') {
      const scheduled = request.trigger === 'review'
      await ctx.db.patch(requestId, { status: 'rejected' as const })
      await markRunOutcome(ctx, run?._id, 'declined')
      await ctx.db.patch(record._id, {
        // Declining still has to leave a next look scheduled, or the case
        // silently stops being reviewed at all.
        reviewDate: newReviewDate?.trim() || addDays(30),
        history: await appendHistory(ctx, record.caseId, record.history, {
          date: nowIso(),
          title: scheduled ? 'Held open — not resolved at scheduled review' : 'Resolution request declined',
          actor: 'Moderator' as const,
          detail: scheduled
            ? `${panelNote}${trimmedBasis} The case remains unresolved; a later submission or scheduled review can resolve it. The deadline is unchanged.`
            : `${panelNote}${trimmedBasis}`,
          kind: 'review' as const,
          protocolVersion: CURRENT_PROTOCOL_VERSION,
          sealed: false,
        }),
      })
      return null
    }

    if (decision === 'reschedule') {
      if (!newReviewDate || !/^\d{4}-\d{2}-\d{2}$/.test(newReviewDate)) {
        throw new ConvexError({
          code: 'INVALID',
          message: 'Rescheduling requires the next review date as YYYY-MM-DD.',
        })
      }
      if (newReviewDate <= today()) {
        throw new ConvexError({ code: 'INVALID', message: 'The next review date must be in the future.' })
      }
      await ctx.db.patch(requestId, { status: 'rescheduled' as const })
      await markRunOutcome(ctx, run?._id, 'declined')
      // Where the panel also proposed a next review date and the moderator
      // set a different one, that difference is part of the same disclosure:
      // a rescheduled case's only public fact is when it will be looked at
      // again, and whose date that was should not be a matter of inference.
      const dateNote =
        proposal?.proposedReviewDate && proposal.proposedReviewDate !== newReviewDate
          ? `The panel proposed ${proposal.proposedReviewDate} for the next review; the moderator set ${newReviewDate}. `
          : ''
      await ctx.db.patch(record._id, {
        reviewDate: newReviewDate,
        history: await appendHistory(ctx, record.caseId, record.history, {
          date: nowIso(),
          title: `Next review set for ${newReviewDate}`,
          actor: 'Moderator' as const,
          detail: `${panelNote}${dateNote}${trimmedBasis} The case deadline${record.deadline ? ` (${record.deadline})` : ''} is unchanged — this only sets when the case is looked at again.`,
          kind: 'review' as const,
          protocolVersion: CURRENT_PROTOCOL_VERSION,
          sealed: false,
        }),
      })
      return null
    }

    const wasAlreadyResolved = Boolean(record.resolution && record.resolution !== 'unresolved')
    const changeNote = wasAlreadyResolved
      ? ` This changes the resolution previously recorded as ${outcomeLabel(record.resolution!)} on ${record.resolutionDate ?? 'an earlier date'}; the prior resolution stays in the case history above (the rules — a resolution is never silently overwritten).`
      : ''

    // Promote the key evidence this resolution actually rests on: what the
    // panel's own research surfaced, and — where the submitter's proposal
    // matched the decision and survived screening — the submitted links.
    const date = today()
    const supportingAdditions: EvidenceItem[] = []
    const contradictoryAdditions: EvidenceItem[] = []
    for (const report of run?.resolutionReports ?? []) {
      for (const source of report.supportingSources) {
        supportingAdditions.push({
          title: source,
          source: `Independent research (${report.model})`,
          url: /^https?:\/\//.test(source) ? source : undefined,
          date,
          origin: 'independent-search',
        })
      }
      for (const source of report.contradictorySources) {
        contradictoryAdditions.push({
          title: source,
          source: `Independent research (${report.model})`,
          url: /^https?:\/\//.test(source) ? source : undefined,
          date,
          origin: 'independent-search',
        })
      }
    }
    // A scheduled review has nothing submitted to screen, so it has no
    // triage row; the moderator's own decision is the gate there.
    const screenedOk = request.triage?.onTopic ?? true
    if (screenedOk && request.proposedResolution === decision) {
      for (const url of request.evidenceUrls) {
        supportingAdditions.push({
          title: url,
          source: 'Submitted for review',
          url,
          date,
          origin: 'submitted',
        })
      }
    }

    /**
     * What the moderator changed in the panel's proposal, on the same terms as
     * an interpretation: the outcome named on both sides, the basis diffed
     * with only the published side stored.
     *
     * Absent where no panel ran — with no proposal there is nothing to have
     * departed from, and an empty `changed` list would claim agreement with
     * something that never existed.
     */
    const resolutionEdit = proposal
      ? (() => {
          const changed: Array<'outcome' | 'basis'> = []
          if (proposal.verdict !== decision) changed.push('outcome')
          if (proposal.reasoning.trim() !== trimmedBasis) changed.push('basis')
          return {
            changed,
            decidedAt: date,
            ...(changed.includes('basis')
              ? { basisDiff: publishableDiff(proposal.reasoning, trimmedBasis) }
              : {}),
            ...(changed.includes('outcome') ? { outcomeFrom: proposal.verdict } : {}),
          }
        })()
      : undefined

    await ctx.db.patch(requestId, { status: 'approved' as const })
    // The edit is already computed above; recording every decision as
    // 'approved-verbatim' regardless made the queue's acceptance rate claim
    // the panel was taken as written even where a moderator had overruled its
    // verdict outright.
    await markRunOutcome(
      ctx,
      run?._id,
      resolutionEdit && resolutionEdit.changed.length > 0 ? 'approved-edited' : 'approved-verbatim',
    )
    await ctx.db.patch(record._id, {
      resolution: decision,
      resolutionDate: date,
      resolutionBasis: trimmedBasis,
      resolutionEdit,
      // A resolved case needs no further scheduled reviews.
      reviewDate: undefined,
      supportingEvidence: dedupeInto(record.supportingEvidence ?? [], supportingAdditions),
      contradictoryEvidence: dedupeInto(record.contradictoryEvidence ?? [], contradictoryAdditions),
      history: await appendHistory(ctx, record.caseId, record.history, {
        date: nowIso(),
        title: `${wasAlreadyResolved ? 'Resolution changed' : 'Resolution approved'}: ${outcomeLabel(decision)}`,
        actor: 'Moderator' as const,
        detail: `${trimmedBasis}${changeNote}`,
        kind: 'resolution' as const,
        // The same link the publication entry carries (approveDraft): a
        // decision reached under a published program should point at that
        // program from the entry that records it, not leave the reader to
        // know the /procedure page exists.
        links: [
          {
            label: 'The program the models were run under',
            url: `/cases/${request.caseId}/procedure`,
          },
        ],
        protocolVersion: CURRENT_PROTOCOL_VERSION,
        sealed: false,
      }),
    })
    return null
  },
})

/* --- Metrics -------------------------------------------------------------- */

/**
 * The early signals worth watching, per the architecture's own list: whether
 * the two researchers agree, how often the panel finds nothing, how often a
 * person accepts the recommendation, how often they amend it, how much search
 * the panel actually does, and what a case costs.
 *
 * Computed on read from the panel runs rather than maintained as counters.
 * These are read by one moderator occasionally, and a derived counter that
 * drifts from the rows it summarises is worse than a scan.
 */
export const panelMetrics = query({
  args: {},
  returns: v.union(v.null(), metricsShape),
  handler: async (ctx) => {
    if ((await moderatorHandle(ctx)) === null) return null
    const runs = await ctx.db.query('panelRuns').take(1000)

    const interpretation = runs.filter((run) => run.kind === 'interpretation')
    const decided = interpretation.filter((run) => run.outcome !== 'pending')
    const approved = interpretation.filter(
      (run) => run.outcome === 'approved-verbatim' || run.outcome === 'approved-edited',
    )
    const twoResearchers = interpretation.filter((run) => (run.interpretationReports ?? []).length >= 2)
    const agreed = twoResearchers.filter((run) => {
      const reports = run.interpretationReports ?? []
      return reports.every((report) => report.classification === reports[0].classification)
    })
    const noPrediction = interpretation.filter(
      (run) => run.interpretationSynthesis?.classification === 'no-prediction',
    )

    const resolution = runs.filter((run) => run.kind === 'resolution')
    const resolutionDecided = resolution.filter((run) => run.outcome !== 'pending')
    // Both approval kinds count as acceptance, as on the interpretation side:
    // a moderator who tightened the wording still accepted the panel's work,
    // and the edit rate below is where that shows up.
    const resolutionApproved = resolution.filter(
      (run) => run.outcome === 'approved-verbatim' || run.outcome === 'approved-edited',
    )

    const searches = runs.flatMap((run) => run.usage)
    const ratio = (numerator: number, denominator: number) =>
      denominator === 0 ? null : Math.round((numerator / denominator) * 1000) / 10

    return {
      interpretationRuns: interpretation.length,
      researcherAgreementRate: ratio(agreed.length, twoResearchers.length),
      noPredictionRate: ratio(noPrediction.length, interpretation.length),
      humanAcceptanceRate: ratio(approved.length, decided.length),
      editRate: ratio(
        interpretation.filter((run) => run.outcome === 'approved-edited').length,
        approved.length,
      ),
      resolutionRuns: resolution.length,
      resolutionAcceptanceRate: ratio(resolutionApproved.length, resolutionDecided.length),
      resolutionEditRate: ratio(
        resolution.filter((run) => run.outcome === 'approved-edited').length,
        resolutionApproved.length,
      ),
      searchesPerRun:
        runs.length === 0
          ? null
          : Math.round(
              (searches.reduce((sum, usage) => sum + usage.webSearches + usage.xSearches, 0) / runs.length) * 10,
            ) / 10,
      runsWithNoLiveSearch: runs.filter((run) => !run.usage.some((usage) => usage.searchUsed)).length,
      totalCostUsd: Math.round(runs.reduce((sum, run) => sum + run.costUsd, 0) * 100) / 100,
      costPerInterpretationUsd:
        interpretation.length === 0
          ? null
          : Math.round(
              (interpretation.reduce((sum, run) => sum + run.costUsd, 0) / interpretation.length) * 10_000,
            ) / 10_000,
      costPerResolutionUsd:
        resolution.length === 0
          ? null
          : Math.round(
              (resolution.reduce((sum, run) => sum + run.costUsd, 0) / resolution.length) * 10_000,
            ) / 10_000,
    }
  },
})

/**
 * Take a case off the public site now, in any state, for any reason.
 *
 * This is the complaint and emergency path: a legal threat, a safety
 * problem, a case that should never have been opened. It answers a question
 * no other action here does — every existing suppression belongs to a
 * particular machine (opt-out, compliance, a failed author check), and none
 * of them can be reached by a moderator with a lawyer's letter in hand.
 *
 * Withdrawing an interpretation is not a substitute and never was: it
 * unpublishes the wording and leaves the page up, named and linked.
 *
 * Reversible by `restoreCase`, deliberately. A moderator acting fast on a
 * complaint should not have to be right, only quick.
 */
export const suppressCase = mutation({
  args: { caseId: v.string(), basis: v.string() },
  returns: v.null(),
  handler: async (ctx, { caseId, basis }) => {
    await requireModerator(ctx)
    const record = await mustGetCase(ctx, caseId)
    const trimmed = basis.trim()
    if (trimmed.length === 0) {
      throw new ConvexError({ code: 'INVALID', message: 'A basis for the removal is required.' })
    }
    if (record.suppressed) {
      throw new ConvexError({ code: 'BAD_STATE', message: 'This case is already out of public view.' })
    }
    await ctx.db.patch(record._id, {
      suppressed: true,
      suppressedReason: 'moderator' as const,
      restoreRequested: false,
      history: await appendHistory(ctx, record.caseId, record.history, {
        date: nowIso(),
        title: 'Case removed from public view',
        actor: 'Moderator' as const,
        detail: trimmed,
        kind: 'administrative' as const,
        protocolVersion: CURRENT_PROTOCOL_VERSION,
        sealed: false,
      }),
    })
    return null
  },
})

/**
 * Restore a suppressed case to public view — the manual approval the rules
 * require for any restoration. A moderator's own removal is reversible here;
 * so is an opt-out suppression, on review. Compliance-suppressed cases stay
 * down while the source post/account is gone, and a misattributed one cannot
 * come back under a name the record itself calls wrong.
 */
export const restoreCase = mutation({
  args: { caseId: v.string() },
  returns: v.null(),
  handler: async (ctx, { caseId }) => {
    await requireModerator(ctx)
    const record = await mustGetCase(ctx, caseId)
    if (!record.suppressed) {
      throw new ConvexError({ code: 'BAD_STATE', message: 'This case is not suppressed.' })
    }
    if (record.suppressedReason === 'compliance') {
      throw new ConvexError({
        code: 'BAD_STATE',
        message: 'This case was removed by the X compliance check; it cannot be restored while the source is gone.',
      })
    }
    // Restoring a misattributed case would republish the wrong name, because
    // restoration only clears the suppression — there is no action here that
    // reassigns `account`, and the check that caught this compares against
    // that field. So the one safe answer is no. If the attribution was in
    // fact right (a handle renamed between submission and the read, say), the
    // case has to be opened again from the source link rather than un-hidden
    // in a state the record itself still describes as wrong.
    if (record.suppressedReason === 'misattributed') {
      throw new ConvexError({
        code: 'BAD_STATE',
        message:
          'This case names an account that did not write the post; it cannot be restored under that attribution.',
      })
    }
    await ctx.db.patch(record._id, {
      suppressed: false,
      suppressedReason: undefined,
      restoreRequested: false,
      history: await appendHistory(ctx, record.caseId, record.history, {
        date: nowIso(),
        title: 'Case restored to public view',
        actor: 'Moderator' as const,
        detail:
          record.suppressedReason === 'moderator'
            ? 'The matter that took this case down has been resolved.'
            : 'Restoration reviewed and approved under the current rules.',
        kind: 'administrative' as const,
        protocolVersion: CURRENT_PROTOCOL_VERSION,
        sealed: false,
      }),
    })
    return null
  },
})
