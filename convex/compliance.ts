import { v } from 'convex/values'
import { internalMutation, internalQuery } from './_generated/server'
import { CURRENT_PROTOCOL_VERSION, nowIso } from './lib/cases'
import { appendHistory } from './lib/observe'

/**
 * The DB-touching half of the twice-daily X compliance check (the rules
 * §3: "If the original post is deleted or made private... [it stops being
 * shown]"). Split from complianceActions.ts because that file is `'use
 * node'` (the XDK needs Node's `crypto`), and `'use node'` files can't
 * export queries or mutations.
 */

function parseTweetId(sourceUrl: string): string | undefined {
  try {
    const segments = new URL(sourceUrl).pathname.split('/').filter(Boolean)
    const statusIndex = segments.indexOf('status')
    const id = statusIndex >= 0 ? segments[statusIndex + 1] : undefined
    return id && /^\d+$/.test(id) ? id : undefined
  } catch {
    return undefined
  }
}

export const getComplianceTargets = internalQuery({
  args: {},
  returns: v.object({
    cases: v.array(v.object({ caseId: v.string(), account: v.string(), tweetId: v.optional(v.string()) })),
    accountsNeedingUserId: v.array(v.string()),
  }),
  handler: async (ctx) => {
    const cases = (await ctx.db.query('cases').take(500)).filter((c) => !c.suppressed)
    const targets = cases.map((c) => ({
      caseId: c.caseId,
      account: c.account,
      tweetId: parseTweetId(c.sourceUrl),
    }))

    const handles = [...new Set(targets.map((t) => t.account))]
    const accountsNeedingUserId: string[] = []
    for (const handle of handles) {
      const account = await ctx.db
        .query('accounts')
        .withIndex('by_handle', (q) => q.eq('handle', handle))
        .unique()
      if (!account?.xUserId) accountsNeedingUserId.push(handle)
    }

    return { cases: targets, accountsNeedingUserId }
  },
})

export const getCachedUserIds = internalQuery({
  args: { handles: v.array(v.string()) },
  returns: v.array(v.object({ handle: v.string(), xUserId: v.optional(v.string()) })),
  handler: async (ctx, { handles }) => {
    const results = []
    for (const handle of handles) {
      const account = await ctx.db
        .query('accounts')
        .withIndex('by_handle', (q) => q.eq('handle', handle))
        .unique()
      results.push({ handle, xUserId: account?.xUserId })
    }
    return results
  },
})

export const saveAccountUserId = internalMutation({
  args: { handle: v.string(), xUserId: v.string() },
  returns: v.null(),
  handler: async (ctx, { handle, xUserId }) => {
    const account = await ctx.db
      .query('accounts')
      .withIndex('by_handle', (q) => q.eq('handle', handle))
      .unique()
    if (account) {
      await ctx.db.patch(account._id, { xUserId })
    } else {
      // No account row yet (no author action or opt-out has created one) —
      // compliance tracking still needs somewhere to cache the ID.
      await ctx.db.insert('accounts', {
        handle,
        name: handle,
        verified: false,
        participation: 'participating',
        xUserId,
      })
    }
    return null
  },
})

/**
 * Take a case out of public view because X compliance reports its source
 * post or account deleted, suspended, or made private. Never deletes
 * anything — same `suppressed` flag opt-out uses (admin.ts). Applies
 * regardless of confirmation state: unlike opt-out (which only suppresses
 * cases the author hasn't adopted), compliance can't leave a case up just
 * because it was confirmed — the underlying post or account is gone
 * either way.
 */
export const suppressForCompliance = internalMutation({
  args: { caseId: v.string(), reason: v.string() },
  returns: v.null(),
  handler: async (ctx, { caseId, reason }) => {
    const record = await ctx.db
      .query('cases')
      .withIndex('by_caseId', (q) => q.eq('caseId', caseId))
      .unique()
    if (!record || record.suppressed) return null
    await ctx.db.patch(record._id, {
      suppressed: true,
      suppressedReason: 'compliance' as const,
      history: await appendHistory(ctx, record.caseId, record.history, {
        date: nowIso(),
        title: 'Case removed from public view',
        actor: 'System' as const,
        detail: reason,
        kind: 'administrative' as const,
        protocolVersion: CURRENT_PROTOCOL_VERSION,
        sealed: false,
      }),
    })
    return null
  },
})
