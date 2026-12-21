import { v } from 'convex/values'
import { internalMutation, internalQuery } from './_generated/server'
import { postContextFields } from './schema'

/**
 * Storage for the shared post-context bundle.
 *
 * Split out from xContextActions.ts because that file runs in the Node
 * runtime, where only actions may be defined — a query or mutation there is
 * rejected at push time, not at call time. The fetch itself needs Node (it
 * borrows the app-only bearer minted with Node crypto); reading and writing
 * the cache does not, so it lives here and the action reaches it through
 * ctx.runQuery / ctx.runMutation.
 */

export const get = internalQuery({
  args: { tweetId: v.string() },
  returns: v.union(v.object(postContextFields), v.null()),
  handler: async (ctx, { tweetId }) => {
    const row = await ctx.db
      .query('postContexts')
      .withIndex('by_tweetId', (q) => q.eq('tweetId', tweetId))
      .unique()
    if (!row) return null
    const { _id, _creationTime, ...fields } = row
    return fields
  },
})

export const store = internalMutation({
  args: v.object(postContextFields),
  returns: v.null(),
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query('postContexts')
      .withIndex('by_tweetId', (q) => q.eq('tweetId', args.tweetId))
      .unique()
    if (existing) {
      await ctx.db.patch(existing._id, args)
      return null
    }
    await ctx.db.insert('postContexts', args)
    return null
  },
})

/**
 * Drop a cached bundle so the next run fetches again. Used when a moderator
 * reruns a draft, which is the one moment where paying for a second read is
 * clearly wanted — usually because the first attempt was skipped or failed.
 */
export const invalidate = internalMutation({
  args: { tweetId: v.string() },
  returns: v.null(),
  handler: async (ctx, { tweetId }) => {
    const row = await ctx.db
      .query('postContexts')
      .withIndex('by_tweetId', (q) => q.eq('tweetId', tweetId))
      .unique()
    if (row) await ctx.db.delete(row._id)
    return null
  },
})
