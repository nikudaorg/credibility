import type { QueryCtx } from '../_generated/server'
import type { Id } from '../_generated/dataModel'

/**
 * What became of the panel run a case last scheduled.
 *
 * Read off `_scheduled_functions` rather than from a flag on the case, and
 * the reason is the same one that made `panelJob` a job id in the first
 * place: a run takes minutes, and a flag would have to be cleared by the very
 * action that might be what died. The scheduler maintains this state whether
 * or not our code gets to finish.
 *
 * Only the three states anyone acts on are returned. A finished run has
 * already replaced this with its result.
 */
export async function panelJobStatus(
  ctx: QueryCtx,
  jobId: Id<'_scheduled_functions'> | undefined,
): Promise<{ state: 'queued' | 'running' | 'failed'; startedAt: number; error?: string } | undefined> {
  if (!jobId) return undefined
  const job = await ctx.db.system.get(jobId)
  if (!job) return undefined
  const startedAt = job._creationTime
  switch (job.state.kind) {
    case 'pending':
      return { state: 'queued', startedAt }
    case 'inProgress':
      return { state: 'running', startedAt }
    case 'failed':
      return { state: 'failed', startedAt, error: job.state.error }
    default:
      return undefined
  }
}

/**
 * Whether another run is already in flight — scheduled, or executing now.
 *
 * Two panels writing one case's draft is a race whose loser's cost buys
 * nothing, so both things that can start a run (a moderator's rerun, and the
 * sweep that reruns a case once its clarification window closes) check this
 * first.
 */
export async function panelInFlight(
  ctx: QueryCtx,
  jobId: Id<'_scheduled_functions'> | undefined,
): Promise<boolean> {
  const status = await panelJobStatus(ctx, jobId)
  return status?.state === 'queued' || status?.state === 'running'
}
