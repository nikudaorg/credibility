import { v } from 'convex/values'
import { internalMutation, internalQuery } from './_generated/server'
import { xOAuthTokenFields } from './schema'

/**
 * Storage for the bot's OAuth 2.0 user-context grant (schema.ts explains why
 * it exists alongside the OAuth 1.0a credentials rather than replacing them).
 *
 * Default runtime deliberately: the HTTP actions that drive the flow cannot
 * run in Node, and everything here is database work they can call directly.
 */

/** How long an unredeemed authorization stays valid. */
const PENDING_TTL_MS = 10 * 60 * 1000

export const startPending = internalMutation({
  args: { state: v.string(), codeVerifier: v.string() },
  returns: v.null(),
  handler: async (ctx, args) => {
    const now = Date.now()
    // Sweep on write rather than on a cron: the table is only ever touched by
    // this flow, so the moment someone starts an authorization is exactly the
    // moment stale ones are known to be stale and cost nothing to drop.
    const stale = await ctx.db.query('xOAuthPending').collect()
    for (const row of stale) {
      if (now - row.createdAt > PENDING_TTL_MS) await ctx.db.delete(row._id)
    }
    await ctx.db.insert('xOAuthPending', { ...args, createdAt: now })
    return null
  },
})

/**
 * Redeems a `state` for its verifier, deleting it in the same transaction.
 *
 * Single-use by construction. A code that arrives twice — a retried callback,
 * or a replayed one — finds nothing the second time and is refused, which is
 * what stops a captured redirect URL from being useful later.
 */
export const takePending = internalMutation({
  args: { state: v.string() },
  returns: v.union(v.string(), v.null()),
  handler: async (ctx, { state }) => {
    const row = await ctx.db
      .query('xOAuthPending')
      .withIndex('by_state', (q) => q.eq('state', state))
      .unique()
    if (!row) return null
    await ctx.db.delete(row._id)
    if (Date.now() - row.createdAt > PENDING_TTL_MS) return null
    return row.codeVerifier
  },
})

export const storeToken = internalMutation({
  // The table's own fields, so what this accepts is what the table holds.
  args: v.object(xOAuthTokenFields),
  returns: v.null(),
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query('xOAuthTokens')
      .withIndex('by_account', (q) => q.eq('account', args.account))
      .unique()
    // No `updatedAt`: the row carries `_creationTime`, and a refresh moves
    // `expiresAt`, which is the instant anything here actually reads.
    if (existing) await ctx.db.patch(existing._id, args)
    else await ctx.db.insert('xOAuthTokens', args)
    return null
  },
})

export const getToken = internalQuery({
  args: { account: v.string() },
  returns: v.union(
    v.object({
      accessToken: v.string(),
      refreshToken: v.optional(v.string()),
      expiresAt: v.number(),
    }),
    v.null(),
  ),
  handler: async (ctx, { account }) => {
    const row = await ctx.db
      .query('xOAuthTokens')
      .withIndex('by_account', (q) => q.eq('account', account))
      .unique()
    if (!row) return null
    return {
      accessToken: row.accessToken,
      refreshToken: row.refreshToken,
      expiresAt: row.expiresAt,
    }
  },
})
