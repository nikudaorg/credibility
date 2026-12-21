import { ConvexError, v } from 'convex/values'
import { mutation, query, type MutationCtx } from './_generated/server'
import type { Doc } from './_generated/dataModel'
import { getAuthedUser, normalizeHandle } from './lib/auth'
import { CURRENT_PROTOCOL_VERSION, nowIso } from './lib/cases'
import { appendHistory, notify } from './lib/observe'

/**
 * Author actions, per the rules ("The author's rights and objections"): a
 * user signed in with X whose handle
 * matches the case's account can set their position on the interpretation
 * (unconfirmed / confirmed / rejected), publish and edit an official comment,
 * and opt the account back in if it was opted out. None of it changes the
 * published interpretation by itself.
 *
 * A rejection is the first and most visible line of objection: it flags the
 * case disputed and shows a notice on the public page. It deliberately
 * triggers nothing beyond that display — no review, formal or automated,
 * starts because the author rejected — where someone wants to press a
 * material error, that goes to the permanent contact address and a person
 * handles it (the rules, "The author's rights and objections" and the
 * contact channel). And none of it is on a clock: there is no
 * response window, and the author can take a position, change it, or comment
 * for the first time years after publication.
 *
 * Opting out (below, completeOptOut) isn't self-service — a moderator must
 * first issue a link scoped to one handle (admin.ts's createOptOutLink),
 * following a request received at the permanent contact address (§7,
 * §18). The moderator step is the friction; signing in as the exact
 * account the link names is the identity verification a moderator can't
 * reliably do over email.
 */

function today(): string {
  return new Date().toISOString().slice(0, 10)
}

async function authorCase(
  ctx: MutationCtx,
  caseId: string,
): Promise<{ user: Doc<'users'>; record: Doc<'cases'> }> {
  const user = await getAuthedUser(ctx)
  const record = await ctx.db
    .query('cases')
    .withIndex('by_caseId', (q) => q.eq('caseId', caseId))
    .unique()
  // A suppressed case answers exactly as a nonexistent one does, and it has
  // to be this check rather than the authorship check below that catches it.
  // Otherwise the two refusals differ — "no case" versus "not the author" —
  // and that difference is a free existence oracle for any signed-in user:
  // case ids are a dense counter (lib/cases.ts, nextCaseId) with no gaps,
  // these mutations have no rate limit, and suppression never deletes a row,
  // so walking LC-<year>-0001 upward and sorting the two answers apart yields
  // the suppressed set exactly. Matching resolutions.ts, which already does
  // this. The author of a suppressed case cannot act on it either — the page
  // is out of view, and there is nothing there to take a position on.
  if (!record || record.suppressed) {
    throw new ConvexError({ code: 'NOT_FOUND', message: `No case ${caseId}.` })
  }
  if (user.handle !== normalizeHandle(record.account)) {
    throw new ConvexError({
      code: 'NOT_THE_AUTHOR',
      message: 'Only the author of the statement can take this action.',
    })
  }
  return { user, record }
}

/**
 * The author's position on the interpretation, as one reversible setting.
 *
 * Confirming used to be terminal and rejecting was a separate act carrying its
 * own reason text. Both were wrong for what this actually is: a stance the
 * author holds, which they are entitled to change as they think about it or as
 * the record changes around them. So it is one control with three positions,
 * and every move between them is appended to the history — the current stance
 * is mutable, the trail of what was held when is not.
 *
 * None of it changes the published interpretation. That is the point of the
 * §6 bargain: the author gets a prominent, permanent say, and does not get to
 * edit our reading to match what they meant.
 */
export const setConfirmation = mutation({
  args: {
    caseId: v.string(),
    state: v.union(v.literal('unconfirmed'), v.literal('confirmed'), v.literal('disputed')),
  },
  returns: v.null(),
  handler: async (ctx, { caseId, state }) => {
    const { record } = await authorCase(ctx, caseId)
    if (!record.interpretation) {
      throw new ConvexError({ code: 'BAD_STATE', message: 'There is no interpretation yet.' })
    }
    // Idempotent: the control fires on change, and a no-op should not write a
    // history entry saying the author did something.
    if (record.confirmation === state) return null

    const entry =
      state === 'confirmed'
        ? {
            title: 'Author confirmed the formulation',
            detail: 'The author adopted this wording as a fair reading of their statement.',
          }
        : state === 'disputed'
          ? {
              title: 'Author rejected the interpretation',
              detail:
                'The author disagrees with this reading. Their rejection is shown on the case page; it does not by itself change the published interpretation, it does not start a review, and it is not a request to remove the case.',
            }
          : {
              title: 'Author withdrew their response',
              detail:
                'The author returned the case to unconfirmed. Their earlier position stays in this history.',
            }

    await ctx.db.patch(record._id, {
      confirmation: state,
      history: await appendHistory(ctx, record.caseId, record.history, {
        date: nowIso(),
        ...entry,
        actor: 'Author' as const,
        kind: 'status' as const,
        protocolVersion: CURRENT_PROTOCOL_VERSION,
        sealed: true,
      }),
    })
    return null
  },
})

/**
 * Opting back in is self-service — but it takes this explicit action while
 * signed in as the account; merely signing in never opts anyone back in.
 * It reopens the account to future evaluation immediately. Previously
 * suppressed cases are NOT restored here: restoration always goes through
 * manual review (the rules), so this only marks the opt-out-suppressed
 * ones as awaiting that review. Compliance-suppressed cases (source post
 * or account gone from X) are untouched entirely.
 */
export const optIn = mutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const user = await getAuthedUser(ctx)
    const account = await ctx.db
      .query('accounts')
      .withIndex('by_handle', (q) => q.eq('handle', user.handle))
      .unique()
    if (!account || account.participation === 'participating') return null
    await ctx.db.patch(account._id, { participation: 'participating' as const })
    const records = await ctx.db
      .query('cases')
      .withIndex('by_account', (q) => q.eq('account', user.handle))
      .collect()
    let awaitingRestoration = 0
    for (const record of records) {
      if (!record.suppressed || record.restoreRequested) continue
      // Neither of these is the opting-in author's to reopen. Compliance
      // suppression is not theirs to lift while the source is gone, and a
      // misattributed case is indexed under the handle it *wrongly* names —
      // so without this line the person the case is wrong about could opt in
      // and request that the page misnaming them be put back up.
      if (record.suppressedReason === 'compliance') continue
      if (record.suppressedReason === 'misattributed') continue
      await ctx.db.patch(record._id, {
        restoreRequested: true,
        history: await appendHistory(ctx, record.caseId, record.history, {
          date: nowIso(),
          title: 'Restoration requested',
          actor: 'Author' as const,
          detail:
            'The account opted back in. The case stays out of public view until restoration passes review under the current rules — restoration is never automatic.',
          kind: 'administrative' as const,
          protocolVersion: CURRENT_PROTOCOL_VERSION,
          sealed: true,
        }),
      })
      awaitingRestoration += 1
    }
    /**
     * A warning rather than a note in the feed, because this is the one
     * opt-out direction that leaves work behind.
     *
     * Opting out is self-executing: cases come down and nothing more is
     * required of anyone. Opting back in is not — restoration always passes
     * review, never happens automatically, and the author has been told so.
     * Until a moderator looks, an account that asked to be reinstated is
     * waiting on a person who has no other way of knowing.
     */
    if (awaitingRestoration > 0) {
      await notify(ctx, {
        event: 'optout.evaluation',
        level: 'warning',
        message: `@${user.handle} opted back in — ${awaitingRestoration} case(s) awaiting restoration review`,
        group: 'restoration',
        attributes: {
          handle: user.handle,
          direction: 'in',
          cases_awaiting_restoration: awaitingRestoration,
        },
      })
    }
    return null
  },
})

/** Public: lets the opt-out page show context (and a clear error) before requiring sign-in. */
export const getOptOutLink = query({
  args: { token: v.string() },
  returns: v.union(
    v.object({
      handle: v.string(),
      status: v.union(v.literal('pending'), v.literal('used'), v.literal('expired')),
    }),
    v.null(),
  ),
  handler: async (ctx, { token }) => {
    const link = await ctx.db
      .query('optOutLinks')
      .withIndex('by_token', (q) => q.eq('token', token))
      .unique()
    if (!link) return null
    const status: 'pending' | 'used' | 'expired' = link.usedAt
      ? 'used'
      : link.expiresAt < today()
        ? 'expired'
        : 'pending'
    return { handle: link.handle, status }
  },
})

/**
 * The only way an account actually gets opted out (the rules §7): follow a
 * moderator-issued link while signed in as the exact account it names.
 * Because this is a live, Clerk-authenticated action by the account
 * itself — unlike a moderator acting on an email's say-so — the history
 * entry and account verification are recorded with the same confidence a
 * direct author action gets elsewhere in this file.
 */
export const completeOptOut = mutation({
  args: { token: v.string() },
  returns: v.null(),
  handler: async (ctx, { token }) => {
    const user = await getAuthedUser(ctx)
    const link = await ctx.db
      .query('optOutLinks')
      .withIndex('by_token', (q) => q.eq('token', token))
      .unique()
    if (!link) {
      throw new ConvexError({ code: 'NOT_FOUND', message: 'This opt-out link is not valid.' })
    }
    if (link.usedAt) {
      throw new ConvexError({ code: 'ALREADY_USED', message: 'This opt-out link has already been used.' })
    }
    if (link.expiresAt < today()) {
      throw new ConvexError({ code: 'EXPIRED', message: 'This opt-out link has expired. Request a new one.' })
    }
    if (user.handle.toLowerCase() !== link.handle.toLowerCase()) {
      throw new ConvexError({
        code: 'WRONG_ACCOUNT',
        message: `This link is for @${link.handle}. You're signed in as @${user.handle}.`,
      })
    }

    const account = await ctx.db
      .query('accounts')
      .withIndex('by_handle', (q) => q.eq('handle', user.handle))
      .unique()
    if (account) {
      await ctx.db.patch(account._id, { participation: 'opted-out' as const, verified: true })
    } else {
      await ctx.db.insert('accounts', {
        handle: user.handle,
        name: user.name,
        verified: true,
        participation: 'opted-out' as const,
      })
    }

    const records = await ctx.db
      .query('cases')
      .withIndex('by_account', (q) => q.eq('account', user.handle))
      .collect()
    let suppressed = 0
    for (const record of records) {
      if (record.confirmation === 'confirmed') continue
      if (record.suppressed) continue
      await ctx.db.patch(record._id, {
        suppressed: true,
        suppressedReason: 'opt-out' as const,
        history: await appendHistory(ctx, record.caseId, record.history, {
          date: nowIso(),
          title: 'Case removed from public view',
          actor: 'Author' as const,
          detail:
            'The account opted out of the service via a moderator-issued, identity-verified link. Unadopted cases are removed.',
          kind: 'administrative' as const,
          protocolVersion: CURRENT_PROTOCOL_VERSION,
          sealed: true,
        }),
      })
      suppressed += 1
    }

    await ctx.db.patch(link._id, { usedAt: today(), usedBy: user.handle })
    /**
     * Rare, irreversible without review, and the strongest thing an author
     * can say to this site — so it goes in the stream that keeps a record and
     * has a mute button, not the one that scrolls.
     *
     * The count matters as much as the fact. An opt-out that took nothing
     * down and one that took nine cases down are the same event and very
     * different mornings.
     */
    await notify(ctx, {
      event: 'optout.evaluation',
      level: 'warning',
      message: `@${user.handle} opted out of evaluation — ${suppressed} case(s) removed from public view`,
      group: 'opt-out',
      attributes: { handle: user.handle, direction: 'out', cases_suppressed: suppressed },
    })
    return null
  },
})
