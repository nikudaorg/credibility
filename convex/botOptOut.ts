import { v } from 'convex/values'
import { internalQuery, mutation, query } from './_generated/server'
import { getAuthedUser, normalizeHandle } from './lib/auth'
import { notify } from './lib/observe'

/**
 * X's platform rules for automated accounts require letting anyone opt out
 * of receiving automated replies/mentions from the bot. This has nothing
 * to do with opting an account out of evaluation (authors.ts,
 * admin.createOptOutLink) — it's purely about whether @LogThisCall will
 * ever reply to a given person, regardless of whether they're a submitter,
 * a source account, or neither. Self-service and universal: no moderator,
 * no link, no case required — any signed-in X user can toggle it directly.
 */

/** Public: null if not signed in, otherwise this handle's current status. */
export const getStatus = query({
  args: {},
  returns: v.union(v.literal('opted-out'), v.literal('participating'), v.null()),
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity()
    if (!identity) return null
    const rawHandle = identity.nickname ?? identity.preferredUsername
    if (!rawHandle) return null
    const row = await ctx.db
      .query('botOptOuts')
      .withIndex('by_handle', (q) => q.eq('handle', normalizeHandle(rawHandle)))
      .unique()
    return row ? 'opted-out' : 'participating'
  },
})

export const optOut = mutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const user = await getAuthedUser(ctx)
    const existing = await ctx.db
      .query('botOptOuts')
      .withIndex('by_handle', (q) => q.eq('handle', user.handle))
      .unique()
    if (!existing) {
      await ctx.db.insert('botOptOuts', { handle: user.handle })
      // X's platform rules require this to work, so a run of them is worth
      // seeing: it is either the bot behaving badly enough that people are
      // switching it off, or the rule doing exactly its job.
      await notify(ctx, {
        event: 'optout.bot',
        level: 'info',
        message: `@${user.handle} opted out of replies from the bot`,
        attributes: { handle: user.handle, direction: 'out' },
      })
    }
    return null
  },
})

export const optIn = mutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const user = await getAuthedUser(ctx)
    const existing = await ctx.db
      .query('botOptOuts')
      .withIndex('by_handle', (q) => q.eq('handle', user.handle))
      .unique()
    if (existing) {
      await ctx.db.delete(existing._id)
      await notify(ctx, {
        event: 'optout.bot',
        level: 'info',
        message: `@${user.handle} opted back in to replies from the bot`,
        attributes: { handle: user.handle, direction: 'in' },
      })
    }
    return null
  },
})

/**
 * Internal: the bot (xBotActions.ts) checks this before doing anything —
 * before creating a case, before any reply of any kind — for whoever
 * tagged it. An opted-out person gets silence, not even an automated
 * "you're opted out" notice, since that would itself be exactly the kind
 * of automated reply they opted out of.
 */
export const isOptedOut = internalQuery({
  args: { handle: v.string() },
  returns: v.boolean(),
  handler: async (ctx, { handle }) => {
    // Normalized: the X API reports the handle in its display casing, while
    // rows are stored lowercased — an exact-case lookup would silently fail
    // to honor an opt-out, which X's platform rules do not allow.
    const row = await ctx.db
      .query('botOptOuts')
      .withIndex('by_handle', (q) => q.eq('handle', normalizeHandle(handle)))
      .unique()
    return row !== null
  },
})
