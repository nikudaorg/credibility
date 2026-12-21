import { v } from 'convex/values'
import { query } from './_generated/server'
import { procedureStep } from './schema'

/**
 * The one public window onto a panel run.
 *
 * Everything else about a run stays on the reviewer-only `panelRuns` row —
 * the reports, the synthesis, the verdicts, the costs. What comes out here is
 * the method: which model was called, in what order, with exactly what system
 * prompt, exactly what user message, which schema the provider enforced, and
 * which search tools it had. The prompts are recorded at run time with any
 * unreviewed material already replaced by a visible marker (lib/procedure.ts),
 * so this query does not have to redact anything itself — and cannot forget to.
 *
 * Gated on the case being published, and on the same visibility rule as the
 * case page. A run's prompts quote the source post and the posts around it;
 * publishing that while the case still shows nothing but a link would put
 * material on a public page ahead of the review that decides whether it
 * belongs there at all, and a suppressed case must not have a back door.
 */

const publicRun = v.object({
  kind: v.union(v.literal('interpretation'), v.literal('resolution')),
  ranAt: v.string(),
  steps: v.array(procedureStep),
})

export const forCase = query({
  args: { caseId: v.string() },
  returns: v.union(
    v.null(),
    v.object({
      caseId: v.string(),
      title: v.string(),
      /** False while the case is still under review: there is a record, but it is not published yet. */
      published: v.boolean(),
      runs: v.array(publicRun),
    }),
  ),
  handler: async (ctx, { caseId }) => {
    const record = await ctx.db
      .query('cases')
      .withIndex('by_caseId', (q) => q.eq('caseId', caseId))
      .unique()
    if (!record || record.suppressed === true) return null

    const published = Boolean(record.interpretation) && record.confirmation !== 'awaiting-review'
    if (!published) {
      return { caseId: record.caseId, title: 'Statement under review', published: false, runs: [] }
    }

    const runs = await ctx.db
      .query('panelRuns')
      .withIndex('by_caseId', (q) => q.eq('caseId', caseId))
      .collect()

    return {
      caseId: record.caseId,
      title: record.title,
      published: true,
      runs: runs
        // Runs from before the procedure was recorded have nothing to show.
        // Listing them empty would suggest a run that made no calls.
        .filter((run) => (run.procedure ?? []).length > 0)
        .sort((a, b) => a._creationTime - b._creationTime)
        .map((run) => ({
          kind: run.kind,
          ranAt: run.ranAt,
          steps: run.procedure,
        })),
    }
  },
})
