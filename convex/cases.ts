import { v } from 'convex/values'
import { query } from './_generated/server'
import type { Doc } from './_generated/dataModel'
import { caseFields } from './schema'
import { normalizeHandle } from './lib/auth'

// Public shape: everything except reviewer-only / internal-bookkeeping
// fields — including the AI draft (internal editorial input until a
// moderator approves it), a panel finding of no recordable prediction (a
// conclusion nobody has reviewed yet, which is exactly what must not appear
// publicly), and the legacy stated-confidence score.
//
// `revisions`, `reviewDate` and `reviewEdit` are deliberately *not* stripped.
// Superseded interpretations are part of the public record — that is what
// makes "never silently rewritten" checkable from outside — publishing the
// next review date is what keeps a rescheduled review from looking like a
// moved deadline, and `reviewEdit` is what distinguishes an approval from a
// rubber stamp.
//
// `submitterContext` and the history entry's `submitterNote` are legacy: the
// form field they came from is gone. Both are still stripped, because rows
// written before it went still carry them and a stranger's unreviewed words
// about the person a page names have no place on that page. The record still
// shows that a request was made, when, and through which channel. `panelJob`
// is stripped too; it is a scheduler handle the review queue reads.
//
// `awaitingAttribution` is stripped because a reader never sees such a case
// at all — `visible` filters it out until the author is checked.
// `clarificationReviewDue` goes with `panelJob`: it is when the pipeline
// reruns itself, and the rule it implements — the author's week to change
// what the post claims — is published in the rules rather than as a date on
// one case.
//
// `closure` is deliberately *not* stripped. It is a moderator's own written
// decision that this case holds nothing recordable, and it is the only thing
// that lets a closed case read as closed rather than as perpetually pending.
const {
  normalizedSourceUrl: _normalizedSourceUrl,
  awaitingAttribution: _awaitingAttribution,
  suppressed: _suppressed,
  suppressedReason: _suppressedReason,
  restoreRequested: _restoreRequested,
  draft: _draft,
  noPrediction: _noPrediction,
  panelJob: _panelJob,
  clarificationReviewDue: _clarificationReviewDue,
  ...publicCaseFields
} = caseFields

const publicCaseDoc = v.object({
  _id: v.id('cases'),
  _creationTime: v.number(),
  ...publicCaseFields,
})

function toPublic(record: Doc<'cases'>) {
  const {
    normalizedSourceUrl: _normalized,
    awaitingAttribution: _awaiting,
    suppressed: _flag,
    suppressedReason: _reason,
    restoreRequested: _restore,
    draft: _internalDraft,
    noPrediction: _noPrediction,
    panelJob: _panelJob,
    clarificationReviewDue: _clarificationDue,
    ...publicRecord
  } = record
  // Until human review approves an interpretation, the public page carries
  // only the source link, case identifier, submission date, and status —
  // even if an older row still holds substantive fields from before this
  // rule existed.
  if (record.confirmation === 'awaiting-review') {
    return {
      ...publicRecord,
      title: 'Statement under review',
      interpretation: undefined,
      criteria: undefined,
      deadline: undefined,
      reviewDate: undefined,
      wordingStrength: undefined,
      draftMeta: undefined,
      // A rerun puts a published case back into review without clearing this,
      // and it is a statement about an approval that has been superseded.
      reviewEdit: undefined,
      publishedAt: undefined,
      resolution: undefined,
    }
  }
  return publicRecord
}

function visible(record: Doc<'cases'>): boolean {
  return record.suppressed !== true && record.awaitingAttribution !== true
}

export const list = query({
  args: {},
  returns: v.array(publicCaseDoc),
  handler: async (ctx) => {
    // `.order('desc')` is load-bearing, not a tidy-up. Without it `take` walks
    // the table forward and returns the hundred *oldest* rows, so the register
    // would freeze on the first hundred cases ever opened and silently stop
    // showing new ones — the newest case never appearing on the public page
    // that exists to show it. Suppressed rows are still fetched (suppression
    // is not an index) and consume slots, which is why the buffer is larger
    // than the page: it keeps a run of suppressed cases from thinning the
    // list. Beyond a few hundred cases this needs real pagination.
    const recent = await ctx.db.query('cases').order('desc').take(300)
    // Register order: newest activity first (published date, else submission).
    return recent
      .filter(visible)
      .sort((a, b) =>
        (b.publishedAt ?? b.submittedAt).localeCompare(a.publishedAt ?? a.submittedAt),
      )
      .slice(0, 100)
      .map(toPublic)
  },
})

export const get = query({
  args: { caseId: v.string() },
  returns: v.union(publicCaseDoc, v.null()),
  handler: async (ctx, { caseId }) => {
    const record = await ctx.db
      .query('cases')
      .withIndex('by_caseId', (q) => q.eq('caseId', caseId))
      .unique()
    return record && visible(record) ? toPublic(record) : null
  },
})

export const forAccount = query({
  args: { handle: v.string() },
  returns: v.array(publicCaseDoc),
  handler: async (ctx, { handle }) => {
    const cases = await ctx.db
      .query('cases')
      .withIndex('by_account', (q) => q.eq('account', normalizeHandle(handle)))
      .take(100)
    return cases.filter(visible).map(toPublic)
  },
})
