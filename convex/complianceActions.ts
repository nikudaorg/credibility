'use node'

import type { Client } from '@xdevplatform/xdk'
import { v } from 'convex/values'
import { internal } from './_generated/api'
import { scheduledJob } from './observability'
import { internalAction, type ActionCtx } from './_generated/server'
import { getXClient } from './lib/xClient'

/**
 * Twice a day (crons.ts), checks X's Batch Compliance API
 * (https://docs.x.com/x-api/compliance/batch-compliance/introduction) for
 * every source post and account a case currently points to, and suppresses
 * — never deletes — any case whose post or account has been deleted,
 * suspended, or made private (the rules §3). Suppression reuses the same
 * `suppressed` flag opt-out already uses (compliance.ts).
 *
 * Compliance jobs are inherently poll-based — X has no webhook for this —
 * and can take longer to finish than a single action's execution window,
 * so this spreads across scheduled calls (create+upload, then a
 * self-rescheduling poll) rather than blocking on one long-running action.
 *
 * A reversal (an account un-suspended or un-protected; there's no
 * "undelete" for a post) is logged but never auto-restores a case —
 * restoring already requires moderator review for opt-out (the rules §7),
 * and the same caution applies here.
 *
 * Honest limitation: the upload/download wire format below (newline-
 * delimited plain-text IDs to upload, newline-delimited JSON results to
 * download) follows the long-established Batch Compliance convention —
 * it's a pre-signed direct-storage transfer, not part of the X API's own
 * OpenAPI spec, so this isn't independently verifiable against a live
 * payload yet. The `action` string values used below to decide what counts
 * as "suppress-worthy" (delete/suspend/protect/deactivate/bounce, but
 * never anything starting with "un") are similarly the documented
 * convention, not confirmed against a live result file.
 */

const POLL_DELAY_MS = 2 * 60_000
const MAX_POLL_ATTEMPTS = 10

interface IdMapping {
  xId: string
  caseIds: string[]
}

export const startComplianceCheck = internalAction({
  args: {},
  returns: v.null(),
  handler: async (ctx): Promise<null> =>
    scheduledJob(ctx, 'X compliance check', async () => {
      // Inside the wrapper rather than before it: this throws whenever the X
      // credentials are unset or wrong, which is the single likeliest way
      // this job fails, and outside it that throw would be invisible.
      const client = getXClient()
      const { cases, accountsNeedingUserId } = await ctx.runQuery(
        internal.compliance.getComplianceTargets,
        {},
      )

      if (accountsNeedingUserId.length > 0) {
        await resolveUserIds(ctx, client, accountsNeedingUserId)
      }

      const tweetMapping = groupByXId(cases.map((c) => ({ xId: c.tweetId, caseId: c.caseId })))
      await startJob(ctx, client, 'tweets', tweetMapping)

      const handles = [...new Set(cases.map((c) => c.account))]
      const cached = await ctx.runQuery(internal.compliance.getCachedUserIds, { handles })
      const xUserIdByHandle = new Map(
        cached.filter((c) => c.xUserId).map((c) => [c.handle, c.xUserId as string]),
      )
      const userMapping = groupByXId(
        cases.map((c) => ({ xId: xUserIdByHandle.get(c.account), caseId: c.caseId })),
      )
      await startJob(ctx, client, 'users', userMapping)

      // Both jobs are away. Returning here is what releases the heartbeat, so
      // a run that dies on the second `startJob` no longer reports success —
      // which is exactly what it used to do, with the heartbeat sitting
      // between the two calls.
      return { cases_checked: cases.length, accounts_checked: handles.length }
    }),
})

function groupByXId(pairs: Array<{ xId: string | undefined; caseId: string }>): IdMapping[] {
  const byId = new Map<string, Set<string>>()
  for (const { xId, caseId } of pairs) {
    if (!xId) continue
    const set = byId.get(xId) ?? new Set<string>()
    set.add(caseId)
    byId.set(xId, set)
  }
  return [...byId.entries()].map(([xId, caseIds]) => ({ xId, caseIds: [...caseIds] }))
}

async function resolveUserIds(ctx: ActionCtx, client: Client, handles: string[]): Promise<void> {
  for (let i = 0; i < handles.length; i += 100) {
    const batch = handles.slice(i, i + 100)
    try {
      const response = await client.users.getByUsernames(batch)
      for (const user of response.data ?? []) {
        if (!user.username || !user.id) continue
        await ctx.runMutation(internal.compliance.saveAccountUserId, {
          handle: user.username,
          xUserId: user.id,
        })
      }
    } catch (error) {
      console.error('Failed to resolve user IDs for compliance check:', error)
    }
  }
}

async function startJob(
  ctx: ActionCtx,
  client: Client,
  type: 'tweets' | 'users',
  mapping: IdMapping[],
): Promise<void> {
  if (mapping.length === 0) return
  const created = await client.compliance.createJobs({ type, name: `logthiscall-${type}-${Date.now()}` })
  const job = created.data
  if (!job?.id || !job.uploadUrl) {
    console.error(`Unexpected createJobs response for ${type}:`, JSON.stringify(created))
    return
  }

  const response = await fetch(job.uploadUrl, {
    method: 'PUT',
    headers: { 'Content-Type': 'text/plain' },
    body: mapping.map((m) => m.xId).join('\n'),
  })
  if (!response.ok) {
    console.error(`Compliance upload failed for ${type} job ${job.id}: HTTP ${response.status}`)
    return
  }

  await ctx.scheduler.runAfter(POLL_DELAY_MS, internal.complianceActions.pollComplianceJob, {
    jobId: job.id,
    type,
    attempt: 1,
    mapping,
  })
}

export const pollComplianceJob = internalAction({
  args: {
    jobId: v.string(),
    type: v.union(v.literal('tweets'), v.literal('users')),
    attempt: v.number(),
    mapping: v.array(v.object({ xId: v.string(), caseIds: v.array(v.string()) })),
  },
  returns: v.null(),
  handler: async (ctx, { jobId, type, attempt, mapping }) => {
    const client = getXClient()
    const check = await client.compliance.getJobsById(jobId)
    const status = check.data?.status

    if (status === 'complete') {
      const downloadUrl = check.data?.downloadUrl
      if (!downloadUrl) {
        console.error(`Compliance job ${jobId} (${type}) complete but has no downloadUrl`)
        return null
      }
      const results = await downloadResults(downloadUrl)
      await applyResults(ctx, type, mapping, results)
      return null
    }

    if (status === 'failed' || status === 'expired') {
      console.error(`Compliance job ${jobId} (${type}) ended with status ${status}`)
      return null
    }

    if (attempt >= MAX_POLL_ATTEMPTS) {
      console.error(`Compliance job ${jobId} (${type}) did not complete after ${attempt} checks; giving up`)
      return null
    }

    await ctx.scheduler.runAfter(POLL_DELAY_MS, internal.complianceActions.pollComplianceJob, {
      jobId,
      type,
      attempt: attempt + 1,
      mapping,
    })
    return null
  },
})

async function downloadResults(url: string): Promise<Array<{ id: string; action: string }>> {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`Compliance results download failed: HTTP ${response.status}`)
  const text = await response.text()
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .flatMap((line) => {
      try {
        const parsed = JSON.parse(line) as { id?: string; action?: string }
        return parsed.id && parsed.action ? [{ id: parsed.id, action: parsed.action }] : []
      } catch {
        return []
      }
    })
}

/** A reversal ("un..." — un-suspend, un-protect) is never suppress-worthy. */
function isSuppressWorthy(action: string): boolean {
  const normalized = action.toLowerCase().trim()
  if (normalized.startsWith('un')) return false
  return ['delete', 'suspend', 'protect', 'deactivat', 'bounce'].some((keyword) => normalized.includes(keyword))
}

async function applyResults(
  ctx: ActionCtx,
  type: 'tweets' | 'users',
  mapping: IdMapping[],
  results: Array<{ id: string; action: string }>,
): Promise<void> {
  const caseIdsById = new Map(mapping.map((m) => [m.xId, m.caseIds]))
  for (const result of results) {
    const caseIds = caseIdsById.get(result.id)
    if (!caseIds) continue

    if (!isSuppressWorthy(result.action)) {
      if (result.action.toLowerCase().startsWith('un')) {
        console.log(`Compliance reversal noted (not auto-restored): ${type} ${result.id} -> ${result.action}`)
      }
      continue
    }

    const subject = type === 'tweets' ? 'source post' : 'account'
    for (const caseId of caseIds) {
      await ctx.runMutation(internal.compliance.suppressForCompliance, {
        caseId,
        reason: `X compliance reports the ${subject} as "${result.action}".`,
      })
    }
  }
}
