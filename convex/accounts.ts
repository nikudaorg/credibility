import { v } from 'convex/values'
import { query } from './_generated/server'
import { accountFields } from './schema'
import { normalizeHandle } from './lib/auth'

// Public shape: everything except internal bookkeeping (the numeric X user
// ID cached for the compliance check, compliance.ts).
const { xUserId: _xUserId, ...publicAccountFields } = accountFields

const accountDoc = v.object({
  _id: v.id('accounts'),
  _creationTime: v.number(),
  ...publicAccountFields,
})

export const get = query({
  args: { handle: v.string() },
  returns: v.union(accountDoc, v.null()),
  handler: async (ctx, { handle }) => {
    const account = await ctx.db
      .query('accounts')
      .withIndex('by_handle', (q) => q.eq('handle', normalizeHandle(handle)))
      .unique()
    if (!account) return null
    const { xUserId: _id, ...publicAccount } = account
    return publicAccount
  },
})
