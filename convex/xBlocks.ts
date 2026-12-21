import { v } from 'convex/values'
import { internalMutation, internalQuery } from './_generated/server'
import { normalizeHandle } from './lib/auth'

/**
 * Accounts the bot refuses to act on, as a cost control rather than a
 * moderation stance.
 *
 * The distinction from botOptOuts matters: an opt-out is *their* choice not
 * to be replied to (X's platform rules require honouring it), while this is
 * *our* choice not to spend anything on them. Both produce silence, so the
 * two are easy to conflate, but they are not interchangeable — an opt-out
 * must never be repurposed as a punishment, and a block must never be
 * presented as a user preference.
 *
 * Keyed by numeric X user ID, not handle: handles can be changed, and a
 * block that a rename defeats is not a block.
 *
 * What this cannot do is stop the charge for the delivery itself. X keeps
 * sending events from accounts you have blocked on X, and pay-per-use bills
 * per event delivered. Blocking removes everything downstream — the reply,
 * and the source-author lookup when one is needed — which is the only part
 * still under our control by the time an event arrives.
 *
 * Deliberately no auto-blocking on suspected abuse. Rate limiting plus
 * one-reply-per-window already bound the spend per account, and a heuristic
 * that blocks the wrong person is worse than a bill that a spending cap
 * already limits.
 *
 * ## Why this does not also block the account on X
 *
 * It cannot, on this tier. `POST /2/users/:id/blocking` and its DELETE
 * counterpart are Enterprise-only; on pay-per-use they answer 403 with
 * `reason: "client-not-enrolled"` and `required_enrollment: "Appropriate
 * Level of API Access"`. The 403's prose blames the app's project
 * attachment, which is misleading — the same OAuth1 credentials succeed on
 * `GET /2/users/:id/blocking`, `users.getMe`, and the bot's own replies, so
 * the app is attached and it is the endpoint that is gated. The XDK reflects
 * the same split: it exposes `getBlocking`, and `blockDms`/`unblockDms` for
 * DMs, but no account block or unblock.
 *
 * Blocking on X by hand no longer stops the bot on its own, and that changed
 * with the move to the X Activity API rather than by design. Account
 * Activity set `user_has_blocked` on every delivery and logFromMention
 * treated it as silence, so a manual block in the X app used to work end to
 * end. XAA sends no equivalent flag and offers no way to ask for one, so a
 * blocked account's mention now arrives indistinguishable from anyone
 * else's.
 *
 * This table is therefore the only block gate, not the discreet alternative
 * to one. Blocking someone on X and expecting the bot to follow suit is the
 * mistake to avoid: add the row here too.
 *
 * If the account ever moves to Enterprise, the missing piece is an action
 * (this file is a mutation module and cannot make network calls) that posts
 * the block and then records the row — in that order only if a failed X call
 * should abort the local block, which it should not: the local row is what
 * actually protects spend.
 *
 * Internal-only, run from the CLI or dashboard:
 *   npx convex run xBlocks:block '{"xUserId":"123","handle":"someone","reason":"spam"}'
 *   npx convex run xBlocks:unblock '{"xUserId":"123"}'
 *   npx convex run xBlocks:list
 */

export const block = internalMutation({
  args: {
    xUserId: v.string(),
    handle: v.string(),
    reason: v.optional(v.string()),
  },
  returns: v.null(),
  handler: async (ctx, { xUserId, handle, reason }) => {
    const existing = await ctx.db
      .query('xBlockedUsers')
      .withIndex('by_xUserId', (q) => q.eq('xUserId', xUserId))
      .unique()
    const fields = {
      xUserId,
      handle: normalizeHandle(handle),
      reason: reason ?? '',
    }
    if (existing) await ctx.db.patch(existing._id, fields)
    else await ctx.db.insert('xBlockedUsers', fields)
    return null
  },
})

export const unblock = internalMutation({
  args: { xUserId: v.string() },
  returns: v.boolean(),
  handler: async (ctx, { xUserId }) => {
    const existing = await ctx.db
      .query('xBlockedUsers')
      .withIndex('by_xUserId', (q) => q.eq('xUserId', xUserId))
      .unique()
    if (!existing) return false
    await ctx.db.delete(existing._id)
    return true
  },
})

export const list = internalQuery({
  args: {},
  returns: v.array(
    v.object({
      xUserId: v.string(),
      handle: v.string(),
      reason: v.optional(v.string()),
    }),
  ),
  handler: async (ctx) => {
    const rows = await ctx.db.query('xBlockedUsers').collect()
    return rows.map((r) => ({
      xUserId: r.xUserId,
      handle: r.handle,
      ...(r.reason ? { reason: r.reason } : {}),
    }))
  },
})
