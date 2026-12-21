import { ConvexError } from 'convex/values'
import type { Doc } from '../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../_generated/server'
import { notify } from './observe'

/**
 * X handles are case-insensitive; every handle stored or compared anywhere
 * in the system uses this normalized form.
 */
export function normalizeHandle(handle: string): string {
  return handle.trim().replace(/^@/, '').toLowerCase()
}

function identityHandle(identity: { nickname?: string; preferredUsername?: string }): string {
  // Sign-in is via X only: `nickname` carries the Clerk username, which
  // Clerk fills from the X handle. No email-derived fallback — a handle
  // must come from the X account itself, or someone signing up with the
  // email <handle>@… could act as that handle's author.
  const raw = identity.nickname ?? identity.preferredUsername
  if (!raw) {
    throw new ConvexError({
      code: 'NO_HANDLE',
      message: 'Sign in with an X account to continue.',
    })
  }
  return normalizeHandle(raw)
}

/**
 * Resolve the signed-in user, provisioning a row on first authenticated
 * call. The handle is re-derived from the live identity on every call and
 * the stored row updated if it changed — X handles can be renamed and
 * released, and authorship checks compare against the handle, so a stale
 * stored handle would let its previous owner keep acting for it.
 */
export async function getAuthedUser(ctx: MutationCtx): Promise<Doc<'users'>> {
  const identity = await ctx.auth.getUserIdentity()
  if (identity === null) {
    throw new ConvexError({ code: 'UNAUTHENTICATED', message: 'Sign in to continue.' })
  }
  const handle = identityHandle(identity)
  const existing = await ctx.db
    .query('users')
    .withIndex('by_token', (q) => q.eq('tokenIdentifier', identity.tokenIdentifier))
    .unique()
  if (existing !== null) {
    if (existing.handle !== handle || (identity.name && existing.name !== identity.name)) {
      /**
       * A rename is worth being told about, and not as trivia.
       *
       * Authorship, author comments and opt-out links all compare X handles,
       * so a handle changing hands is the one identity event in this system
       * with a security consequence: the account that gave the name up keeps
       * its cases, and whoever registers the freed name must not inherit
       * them. The code above is what makes that true. This says when it
       * happened, which is the only way anyone would ever notice a pattern
       * of it.
       */
      if (existing.handle !== handle) {
        await notify(ctx, {
          event: 'user.renamed',
          level: 'info',
          message: `@${existing.handle} is now @${handle}`,
          attributes: { previous_handle: existing.handle, handle },
        })
      }
      await ctx.db.patch(existing._id, { handle, name: identity.name ?? existing.name })
      return (await ctx.db.get(existing._id))!
    }
    return existing
  }

  const userId = await ctx.db.insert('users', {
    tokenIdentifier: identity.tokenIdentifier,
    name: identity.name ?? handle,
    handle,
  })
  // Provisioning is lazy, so this fires on an account's first *write*, not on
  // its first sign-in — someone who signs in and only reads is never
  // provisioned and is never reported. That is the honest boundary: this
  // records people who did something, which is what the notification is for.
  await notify(ctx, {
    event: 'user.created',
    level: 'info',
    message: `@${handle} signed in for the first time`,
    attributes: { handle },
  })
  return (await ctx.db.get(userId))!
}

export async function requireUser(ctx: QueryCtx): Promise<Doc<'users'>> {
  const identity = await ctx.auth.getUserIdentity()
  if (identity === null) {
    throw new ConvexError({ code: 'UNAUTHENTICATED', message: 'Sign in to continue.' })
  }
  const user = await ctx.db
    .query('users')
    .withIndex('by_token', (q) => q.eq('tokenIdentifier', identity.tokenIdentifier))
    .unique()
  if (user === null) {
    throw new ConvexError({ code: 'NOT_PROVISIONED', message: 'User not provisioned.' })
  }
  return user
}
