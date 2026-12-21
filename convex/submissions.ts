import { ConvexError, v } from 'convex/values'
import { type MutationCtx, internalMutation, mutation } from './_generated/server'
import { getAuthedUser, normalizeHandle } from './lib/auth'
import {
  type CreateCaseResult,
  PARTICIPATION_REFUSAL,
  createCase,
  parseXStatusUrl,
} from './lib/cases'
import { caseUrl } from './lib/site'
import { notify } from './lib/observe'
import { enforceRateLimit } from './lib/rateLimit'

/**
 * A source must be a genuine X status permalink. Deriving the account from
 * an arbitrary path let anyone open a public case attributed to a handle
 * they don't control (e.g. `https://x.com.evil/victim/status/1`); requiring
 * `x.com/<handle>/status/<id>` confines attribution to real X permalinks.
 *
 * It does not prove the post's author matches the handle, which matters
 * differently per channel. The web form has only the URL, so a mismatch is
 * possible and the check is all there is. The bot path builds its URL from
 * the replied-to post's ID and its author's handle, both taken from an
 * HMAC-verified X Activity API delivery — X's own assertion about its own
 * data, so the binding is sound. When the delivery omits the handle, the
 * fallback lookup in xBotActions goes to X for it rather than inferring it,
 * which keeps the same property.
 */
function validateSourceUrl(sourceUrl: string) {
  if (!parseXStatusUrl(sourceUrl)) {
    throw new ConvexError({
      code: 'INVALID_URL',
      message: 'Enter a link to a public X post, in the form https://x.com/<account>/status/<id>.',
    })
  }
}

/**
 * Log a call from the web form. Requires a signed-in user.
 *
 * Returns whether the case can be seen yet as well as its identifier. A link
 * typed into this form names an account without proving it wrote the post, so
 * the case opens out of public view; the form says so rather than sending the
 * submitter to a page that is not there.
 */
export const logCall = mutation({
  args: {
    sourceUrl: v.string(),
  },
  returns: v.object({ caseId: v.string(), visible: v.boolean() }),
  handler: async (ctx, args) => {
    const user = await getAuthedUser(ctx)
    validateSourceUrl(args.sourceUrl)
    await enforceRateLimit(ctx, 'submitCase', user.handle)
    // createCase refuses a suppressed case rather than returning it, so there
    // is no caseId here that could send the submitter to a page whose very
    // deadness confirms something exists there.
    const result = await createCase(ctx, {
      sourceUrl: args.sourceUrl,
      channel: 'the web form',
    })
    return { caseId: result.caseId, visible: result.visible }
  },
})

/**
 * Log a call on behalf of the X-bot layer. The bot service authenticates at
 * the HTTP boundary (see http.ts); this runs with its service identity.
 */
/** One reply per (mentioner, source post) inside this window. */
const REPLY_WINDOW_MS = 60 * 60 * 1000

/** Marks that this (mentioner, source post) pair has just been answered. */
async function recordReply(ctx: MutationCtx, submitter: string, sourceKey: string): Promise<void> {
  const now = Date.now()
  const existing = await ctx.db
    .query('xBotReplies')
    .withIndex('by_submitter_and_source', (q) =>
      q.eq('submitterHandle', submitter).eq('sourceKey', sourceKey),
    )
    .unique()
  if (existing) await ctx.db.patch(existing._id, { repliedAt: now })
  else await ctx.db.insert('xBotReplies', { submitterHandle: submitter, sourceKey, repliedAt: now })
}

/**
 * The run of handles X puts at the front of a reply, before anything its
 * author typed.
 *
 * A reply's `text` opens with the accounts carried over from the post being
 * replied to — that post's author, plus everyone it mentioned. The timeline
 * hides them: they are shown as "Replying to @…" above the post, not as
 * words in it. The author neither typed them nor sees them, and the API
 * sends them anyway. (v1.1 marked where they ended with
 * `display_text_range`; v2 has no equivalent, and a webhook delivery cannot
 * request extra fields in any case.)
 *
 * Handles are 1–15 of [A-Za-z0-9_], and the run ends at the first word that
 * is not one. A handle with nothing after it is left in place, because a
 * reply cannot be posted empty — if the text is only handles, the author
 * typed at least the last one. That is the ordinary way to tag a bot, a
 * reply reading just `@LogThisCall`, and it has to keep working.
 */
const CARRIED_HANDLES = /^(?:@[A-Za-z0-9_]{1,15}\s+)*/

/**
 * Whether this reply's author actually asked the bot for anything.
 *
 * Containing `@LogThisCall` does not mean addressing the bot, and the
 * difference is not theoretical. On 2026-08-07 someone replied "Cool. How
 * does this work?" to a post that had tagged the bot; X delivered the text
 * as "@nikudaorg @LogThisCall Cool. How does this work?", the substring
 * check this replaces passed, and a case was opened about a post whose
 * author had asked for nothing. Every reply below a mention inherits the
 * handle that way, so one tagged post could turn its whole thread into
 * cases.
 *
 * The handle therefore has to appear in what the author typed — the text
 * after the carried run. When it appears only inside that run, one thing put
 * it there: the post being replied to carried it. That post is then itself a
 * request to the bot, not a claim anyone asked to have logged, and the
 * reply below it is talking to a person rather than to us.
 *
 * Recognised for free, because every mention X delivers is written to
 * xMentionsSeen — including the ones that reply to nothing, which is the
 * only reason those are recorded at all. Looking the parent up is what
 * settles the one case the text cannot: a handle X prepended and the same
 * handle typed in the same position are the same characters in the same
 * place, so "@someone @LogThisCall log this" under an ordinary post has to
 * be read as intent, and the identical shape under a post that already
 * tagged the bot has to be read as inheritance. Only the parent tells them
 * apart.
 */
async function addressedToBot(
  ctx: MutationCtx,
  args: { text: string; sourceTweetId: string },
  bot: string,
): Promise<boolean> {
  const handle = `@${bot}`
  const text = args.text.toLowerCase().trim()
  if (!text.includes(handle)) return false
  if (text.replace(CARRIED_HANDLES, '').includes(handle)) return true
  const parent = await ctx.db
    .query('xMentionsSeen')
    .withIndex('by_tweetId', (q) => q.eq('tweetId', args.sourceTweetId))
    .unique()
  return parent === null
}

/**
 * A refusal from createCase that the bot answers in words, or null for one
 * it does not recognise (which should keep propagating as the failure it
 * is). Both recognised refusals get the createCase gate's own decision
 * restated in the bot's voice; neither carries a link, because neither has
 * a page to link to.
 */
function refusalReply(error: unknown): string | null {
  if (!(error instanceof ConvexError) || typeof error.data !== 'object' || error.data === null) {
    return null
  }
  const code = (error.data as { code?: string }).code
  if (code === PARTICIPATION_REFUSAL.code) return PARTICIPATION_REFUSAL.message
  if (code === 'POST_TOO_OLD') {
    return 'Cases are opened only for posts made within the past week. No case was opened.'
  }
  return null
}

/**
 * The last step of an accepted mention, shared by both phases below because
 * the source author's handle can arrive either in the delivery or from the
 * fallback lookup, and nothing after that point differs between the two.
 *
 * Always resolves to a reply rather than letting createCase's refusals
 * escape, and the difference is not cosmetic. A throw here propagates out of
 * the whole mutation, which rolls back the xMentionsSeen dedupe row — so X,
 * seeing what it takes for a failed delivery, redelivers, and the same
 * mention re-runs and re-fails on a loop, billed each time. Catching inside
 * the mutation lets the dedupe row commit, and answering with the refusal
 * (plus recordReply, so the per-(submitter, source) window covers repeat
 * attempts too) closes the matter the way an accepted mention closes it.
 *
 * The reply is chosen by what createCase actually found. A fresh case and a
 * duplicate get different sentences, and a settled duplicate is not described
 * as "under review". A suppressed duplicate never reaches the success path at
 * all — createCase refuses it, and refusalReply answers with the same
 * participation line an opted-out account gets: no link, and no explanation
 * that would undo the suppression in the course of describing it.
 */
async function openCaseFromMention(
  ctx: MutationCtx,
  args: { tweetId: string; submitter: string; sourceTweetId: string; sourceAuthorHandle: string },
): Promise<string> {
  const sourceUrl = `https://x.com/${args.sourceAuthorHandle}/status/${args.sourceTweetId}`
  validateSourceUrl(sourceUrl)
  let result: CreateCaseResult
  try {
    result = await createCase(ctx, {
      sourceUrl,
      channel: 'the X bot',
      // The mention itself, as a link. Its text is deliberately not copied
      // across: it is someone else's public post, and the link keeps it
      // attributed to them and current with whatever they later do to it.
      requestUrl: `https://x.com/${args.submitter}/status/${args.tweetId}`,
      submitterHandle: args.submitter,
      // This URL was built from an HMAC-verified X delivery, so the account
      // in it is the post's real author and the case can be seen at once.
      authorVerified: true,
    })
  } catch (error) {
    const refusal = refusalReply(error)
    if (refusal === null) throw error
    /**
     * A refusal is the system working, and still worth counting.
     *
     * Nobody but the person who got the reply ever sees one of these: the
     * mutation commits, the bot answers politely, and no case, no history
     * entry and no failed job records that it happened. Individually that is
     * correct. In aggregate it is the only warning available for two things
     * that matter — an account whose opt-out is being repeatedly tested by
     * one submitter, and a rate limit set so tight that ordinary use trips
     * it. `info`, because none of it is a fault.
     */
    await notify(ctx, {
      event: 'submission.refused',
      level: 'info',
      message: `A bot submission from @${args.submitter} was refused`,
      attributes: {
        code: error instanceof ConvexError ? String((error.data as { code?: string }).code) : 'unknown',
        submitter: args.submitter,
        source_author: args.sourceAuthorHandle,
        channel: 'the X bot',
      },
    })
    await recordReply(ctx, args.submitter, args.sourceTweetId)
    return refusal
  }
  await recordReply(ctx, args.submitter, args.sourceTweetId)
  // A case someone else opened from the web form stays out of public view
  // until its author is checked, so there is no page to link to yet.
  if (!result.visible) {
    return 'This statement is already on the record and under review.'
  }
  const url = caseUrl(result.caseId)
  if (result.kind === 'created') {
    return `Logged. A case page has been created and the statement is under review: ${url}`
  }
  return result.underReview
    ? `This statement is already on the record and under review: ${url}`
    : `This statement is already on the record: ${url}`
}

/**
 * Every gate the bot applies to a mention, in one transaction, before a
 * single billable X call is made.
 *
 * Ordering is the whole point. The read this replaces (`posts.getById`) used
 * to run first, so a mention was billed a read — and then a reply — even
 * when rate limiting went on to refuse it. Now the only X spend a rejected
 * mention can cause is the webhook delivery itself, which is unavoidable
 * once X has sent it.
 *
 * That ordering is also why this returns `needsSourceAuthor` instead of
 * looking the handle up itself. Mutations cannot call X, but more to the
 * point they should not: the lookup is billable, and putting it before these
 * gates would rebuild exactly the abuse surface removed above, where every
 * junk mention costs a read before anything gets to refuse it. So the gates
 * run first, for free, and only a mention that has earned a case sends
 * xBotActions off to buy the one field still missing.
 *
 * Returns null for silence. Silence is the default for anything unwanted: a
 * blocked account, an opted-out account, the bot's own posts, duplicates,
 * and — since the rules give no automated "no" — a mention whose source
 * post cannot be identified at all.
 *
 * Transactional for a reason beyond tidiness: the dedupe insert and the
 * checks that follow have to be atomic, or two near-simultaneous
 * redeliveries of one mention could both pass the seen-check and both reply.
 */
export const logFromMention = internalMutation({
  args: {
    tweetId: v.string(),
    text: v.string(),
    authorHandle: v.string(),
    authorUserId: v.string(),
    sourceTweetId: v.string(),
    sourceAuthorHandle: v.optional(v.string()),
    botHandle: v.string(),
  },
  returns: v.union(
    v.null(),
    v.object({ kind: v.literal('reply'), text: v.string() }),
    v.object({ kind: v.literal('needsSourceAuthor'), sourceTweetId: v.string() }),
  ),
  handler: async (ctx, args) => {
    const submitter = normalizeHandle(args.authorHandle)
    const bot = normalizeHandle(args.botHandle)

    // 1. Dedupe. X retries deliveries it thinks failed, and bills each one.
    const seen = await ctx.db
      .query('xMentionsSeen')
      .withIndex('by_tweetId', (q) => q.eq('tweetId', args.tweetId))
      .unique()
    if (seen) return null
    await ctx.db.insert('xMentionsSeen', { tweetId: args.tweetId })

    // 2. Blocked. This list is now the only block gate: Account Activity
    // used to attach a `user_has_blocked` flag to each delivery, and the X
    // Activity API sends no equivalent, so a blocked account is recognised
    // here or not at all. No loss of protection — the flag never stopped the
    // per-event charge either, and everything expensive still sits below.
    const blocked = await ctx.db
      .query('xBlockedUsers')
      .withIndex('by_xUserId', (q) => q.eq('xUserId', args.authorUserId))
      .unique()
    if (blocked) return null

    // 3. Identity and intent. Kept even though the subscription is now
    // mention-scoped: a reply the bot posts can still quote its own handle,
    // and a self-mention must not open a case about the bot's own posting.
    if (submitter === bot) return null
    if (!(await addressedToBot(ctx, args, bot))) return null
    // The bot's own posts are not claims. Someone replying to one — to ask
    // how it works, or to argue with it — inherits the bot's handle from it
    // the same way, and there is nothing there to log: the "source post"
    // would be the bot's own reply. Only checkable when the delivery named
    // the source author; the path that has to buy that handle re-checks it
    // in completeMentionCase.
    if (args.sourceAuthorHandle && normalizeHandle(args.sourceAuthorHandle) === bot) return null

    // 4. X's platform rules: an opted-out person gets silence, not even a
    // notice saying so, since that would itself be an automated reply.
    const optedOut = await ctx.db
      .query('botOptOuts')
      .withIndex('by_handle', (q) => q.eq('handle', submitter))
      .unique()
    if (optedOut) return null

    // 5. One reply per (mentioner, source post) per window. Rate limiting
    // alone left refusals as expensive as acceptances — it declined the case
    // and then paid for a reply saying so, once per attempt.
    const lastReply = await ctx.db
      .query('xBotReplies')
      .withIndex('by_submitter_and_source', (q) =>
        q.eq('submitterHandle', submitter).eq('sourceKey', args.sourceTweetId),
      )
      .unique()
    if (lastReply && Date.now() - lastReply.repliedAt < REPLY_WINDOW_MS) return null

    // A rate-limited mention gets silence, like every other refusal above.
    //
    // It used to get a public reply saying to try again later, and that made
    // the refusal branch — the one branch an attacker fully controls — the
    // only one that speaks. The reply window keyed on (mentioner, source
    // post) does not bound it: every distinct source post is a fresh key, so
    // one account tagging the bot under five hundred *different* strangers'
    // posts spent its eight tokens and then had the bot post four hundred
    // and ninety-two "you've done this a lot" notices into four hundred and
    // ninety-two unrelated people's threads. That is billable on every post,
    // it is exactly the behaviour X's automation rules suspend an account
    // for, and the people it reached never asked the bot for anything.
    //
    // The window is still recorded, so a burst does not re-enter this path
    // per attempt, and the limit itself is unchanged — only the announcement
    // is gone. Someone who tagged the bot too fast learns that the way they
    // learn every other refusal here: nothing comes back.
    try {
      await enforceRateLimit(ctx, 'submitCase', submitter)
    } catch (error) {
      if (error instanceof ConvexError && typeof error.data === 'object' && error.data !== null) {
        if ((error.data as { code?: string }).code === 'RATE_LIMITED') {
          await recordReply(ctx, submitter, args.sourceTweetId)
          return null
        }
      }
      throw error
    }

    // 6. Accepted. The rate limit is spent either way from here, including
    // on the path where the lookup then fails — which is the right side to
    // err on, since an attempt was made and a redelivery is blocked by the
    // dedupe above rather than by this.
    if (!args.sourceAuthorHandle) {
      return { kind: 'needsSourceAuthor' as const, sourceTweetId: args.sourceTweetId }
    }
    const text = await openCaseFromMention(ctx, {
      tweetId: args.tweetId,
      submitter,
      sourceTweetId: args.sourceTweetId,
      sourceAuthorHandle: args.sourceAuthorHandle,
    })
    return { kind: 'reply' as const, text }
  },
})

/**
 * Write down mentions that reply to nothing.
 *
 * They open no case — there is no post to log — and draw no reply, so until
 * now they left no trace outside a log line. They are recorded because the
 * posts *below* them inherit the bot's handle from them: a reply to one of
 * these arrives carrying "@LogThisCall" that its author never typed, and
 * addressedToBot reads this table to tell that inheritance from intent. A
 * mention nobody wrote down is indistinguishable from a post that never
 * tagged the bot, which is exactly the wrong answer there.
 *
 * Scheduled rather than awaited in the webhook handler, for the same reason
 * processMentions is: X is acknowledged first.
 */
export const noteBareMentions = internalMutation({
  args: { tweetIds: v.array(v.string()) },
  returns: v.null(),
  handler: async (ctx, args) => {
    for (const tweetId of args.tweetIds) {
      // X redelivers, and a bare mention has no later gate to dedupe it.
      const seen = await ctx.db
        .query('xMentionsSeen')
        .withIndex('by_tweetId', (q) => q.eq('tweetId', tweetId))
        .unique()
      if (!seen) await ctx.db.insert('xMentionsSeen', { tweetId })
    }
    return null
  },
})

/**
 * The second half of an accepted mention, run only when the delivery did not
 * name the source post's author and xBotActions bought it with a lookup.
 *
 * Every gate has already passed in logFromMention, and none is re-run: the
 * dedupe row is inserted, the rate limit is spent, and re-checking either
 * here would refuse the very mention that just earned its way through.
 * createCase's own gates — the source author's participation and the post's
 * age — do still run here, because they concern the *source* author, whose
 * identity is the one thing phase one did not have; openCaseFromMention
 * turns their refusals into replies rather than letting them throw.
 *
 * The bot-as-source check is here for that same reason rather than as a
 * repeat: phase one runs it only when the delivery named the source author,
 * and this is the path where it did not. Returns null for silence, since a
 * reply to the bot's own post is not a submission the bot owes an answer to.
 */
export const completeMentionCase = internalMutation({
  args: {
    tweetId: v.string(),
    authorHandle: v.string(),
    sourceTweetId: v.string(),
    sourceAuthorHandle: v.string(),
    botHandle: v.string(),
  },
  returns: v.union(v.string(), v.null()),
  handler: async (ctx, args) => {
    if (normalizeHandle(args.sourceAuthorHandle) === normalizeHandle(args.botHandle)) return null
    return await openCaseFromMention(ctx, {
      tweetId: args.tweetId,
      submitter: normalizeHandle(args.authorHandle),
      sourceTweetId: args.sourceTweetId,
      sourceAuthorHandle: args.sourceAuthorHandle,
    })
  },
})

export const logFromBot = internalMutation({
  args: {
    sourceUrl: v.string(),
    submitterHandle: v.string(),
  },
  returns: v.object({ caseId: v.string(), visible: v.boolean() }),
  handler: async (ctx, args) => {
    validateSourceUrl(args.sourceUrl)
    // Normalized so casing variants of one handle share a rate-limit bucket.
    const submitter = normalizeHandle(args.submitterHandle)
    await enforceRateLimit(ctx, 'submitCase', submitter)
    const result = await createCase(ctx, {
      sourceUrl: args.sourceUrl,
      // No mention to link on this path — it is the bot's key-authenticated
      // fallback, not a webhook delivery — so the requester is named in the
      // channel instead, and the request still lands in the history.
      channel: `the X bot (tagged by @${submitter})`,
      submitterHandle: submitter,
      // The URL arrives in the request body rather than from a signed X
      // delivery, so it proves nothing about who wrote the post.
    })
    // createCase hands back no suppressed case, and `visible` covers the one
    // that is merely waiting on its author check, so the HTTP layer never
    // builds a link to a page that is not there. Its refusals (participation,
    // recency) propagate as errors and become the endpoint's 400.
    return { caseId: result.caseId, visible: result.visible }
  },
})
