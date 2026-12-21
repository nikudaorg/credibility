import { internal } from './_generated/api'
import { httpAction } from './_generated/server'
import { hmacSha256Base64, timingSafeEqual } from './lib/crypto'
import { notify } from './lib/observe'

/**
 * The bot on X (the rules §3, §9), delivered via a webhook. HTTP actions in
 * Convex always run in the default (non-Node) runtime, so this file stays
 * free of the XDK — it only does the minimum needed to answer X directly
 * (the CRC challenge) or to hand off to a Node action that does the real
 * work (xBotActions.ts, which the XDK needs). Registered in http.ts.
 *
 * The transport handshake is confirmed against X's V2 Webhooks reference
 * (docs.x.com/x-api/webhooks/quickstart): the `crc_token` query param, the
 * `{"response_token": "sha256=<base64>"}` reply, the
 * `x-twitter-webhooks-signature` header, and HMAC-SHA256 over the *raw* body
 * keyed by the consumer secret. Webhooks are a shared registry — the same
 * `/2/webhooks` config serves Account Activity and the X Activity API alike
 * — so none of that changed when this moved to XAA, and it is the one half
 * of the migration that needed no rework.
 *
 * What did change is everything below the signature. This used to parse
 * Account Activity's envelope (`tweet_create_events` wrapping a v1.1 tweet)
 * off a `subscriptions/all` subscription, which delivered — and billed —
 * every follow, block, mute and DM the account received so this file could
 * throw them away. XAA subscribes per event type, so the only thing now
 * delivered is `post.mention.create`, and the events that used to be
 * discarded are no longer paid for. See xBotActions.setupWebhook.
 *
 * The payload shape below is X's documented XAA envelope
 * (docs.x.com/x-api/activity/event-payloads), read from a v2 post object
 * rather than a v1.1 one. Two fields carry real risk, because the docs'
 * `post.mention.create` example is not a reply and so shows neither:
 * `referenced_tweets[type=replied_to]` and `in_reply_to_user_id`. Both are
 * standard v2, but "standard" is not "observed", and this app cannot open a
 * case without them. The handling is therefore built to fail loudly and
 * recover rather than to assume: an unresolvable source author falls back to
 * one lookup in xBotActions, and every branch that finds nothing says so in
 * the log with the raw payload alongside.
 */

// X's CRC token is a short base64url nonce. Both this challenge response and
// the event-signature check below are HMAC-SHA256 over their input keyed by
// the same consumer secret, so if this endpoint would sign *arbitrary*
// input it becomes a signing oracle: an attacker sets crc_token to a full
// JSON event body, reads back a valid signature, and POSTs a forged event
// that passes receiveEvent. Constraining crc_token to X's actual token
// shape — base64/base64url characters only, no braces, quotes, colons,
// commas, or whitespace — means a signed value can never be a JSON event
// body (which must contain `{` and `"`), closing the oracle while still
// answering real CRC checks.
const CRC_TOKEN_RE = /^[A-Za-z0-9+/=_-]{1,200}$/

/** The only event type subscribed to (xBotActions.setupWebhook). */
const MENTION_EVENT = 'post.mention.create'

export const crcChallenge = httpAction(async (_ctx, request) => {
  const url = new URL(request.url)
  const crcToken = url.searchParams.get('crc_token')
  if (!crcToken) return new Response('Missing crc_token', { status: 400 })
  if (!CRC_TOKEN_RE.test(crcToken)) return new Response('Malformed crc_token', { status: 400 })
  const consumerSecret = process.env.X_API_CONSUMER_SECRET
  if (!consumerSecret) return new Response('X_API_CONSUMER_SECRET is not configured', { status: 500 })
  const hash = await hmacSha256Base64(consumerSecret, crcToken)
  // Logged because it is the only proof that X can still reach this endpoint.
  // Without it a successful challenge is completely silent, so "X is not
  // sending us events" and "X cannot reach us" look identical from here —
  // and X's own `valid` flag does not separate them either, since it answers
  // from its last check rather than a fresh one.
  console.log('X webhook CRC challenge answered')
  return Response.json({ response_token: `sha256=${hash}` })
})

export const receiveEvent = httpAction(async (ctx, request) => {
  const body = await request.text()

  // X signs each delivery: x-twitter-webhooks-signature carries
  // "sha256=<base64 HMAC of the raw body, keyed by the consumer secret>".
  // Without this check the endpoint would accept forged events from anyone,
  // and it is what lets everything downstream treat the payload's claims
  // about authorship and reply target as X's own rather than a stranger's.
  const consumerSecret = process.env.X_API_CONSUMER_SECRET
  if (!consumerSecret) return new Response('X_API_CONSUMER_SECRET is not configured', { status: 500 })
  const signatureHeader = request.headers.get('x-twitter-webhooks-signature') ?? ''
  const expected = `sha256=${await hmacSha256Base64(consumerSecret, body)}`
  if (!timingSafeEqual(signatureHeader, expected)) {
    console.error('X webhook event rejected: bad or missing signature')
    /**
     * Someone posted to this endpoint claiming to be X and could not prove
     * it. One of these is noise — a scanner, a stale registration, a
     * consumer secret rotated on one side only. A run of them is someone
     * trying to inject mentions the bot would act on, which is the closest
     * thing this service has to an attack surface: everything downstream
     * treats a delivered payload's claims about authorship as X's own.
     *
     * The body is never attached. It is unauthenticated input, and copying
     * it into a third-party issue tracker would let whoever sent it choose
     * what gets stored there.
     */
    await notify(ctx, {
      event: 'webhook.rejected',
      level: 'warning',
      message: 'An X webhook delivery failed its signature check',
      attributes: { signature_present: signatureHeader.length > 0 },
    })
    return new Response('invalid signature', { status: 401 })
  }

  let payload: unknown
  try {
    payload = JSON.parse(body)
  } catch {
    return new Response('invalid JSON', { status: 400 })
  }
  // Logged unconditionally. The shape is documented, but the reply fields
  // below have never been seen in a real XAA delivery, so this stays as the
  // record of what X actually sent — the only way to recognise the envelope
  // differing from the docs.
  console.log('X webhook event:', JSON.stringify(payload))

  const { mentions, bare, unhandled } = extractMentions(payload)

  // Three outcomes, deliberately distinguished. Collapsing them would make
  // "the bot answered nothing" and "nothing needed answering" identical in
  // the logs, which is the failure this file is most exposed to.
  if (unhandled.length > 0) {
    // Only post.mention.create is subscribed to, so anything else means the
    // subscription set has drifted from what this parses — a leftover
    // Account Activity subscription, or a second XAA subscription added by
    // hand. Both are billable, and neither produces anything here.
    console.warn(`X webhook event: unsubscribed event types delivered: ${unhandled.join(', ')}`)
  }
  if (bare.length > 0) {
    // Expected and cheap: someone tagged the bot in a post that replies to
    // nothing. There is no source post to log, and the rules give an
    // opted-out account silence rather than an explanation, so this gets no
    // response at all. Logged only so the volume is visible.
    //
    // Recorded, though. Every reply beneath one of these carries the bot's
    // handle whether or not its author typed it, and submissions.
    // addressedToBot needs to know this post is where that came from.
    console.log(
      `X webhook event: ${bare.length} mention(s) not replying to a post — no response sent`,
    )
    await ctx.scheduler.runAfter(0, internal.submissions.noteBareMentions, { tweetIds: bare })
  }
  if (mentions.length > 0) {
    // Scheduled rather than awaited: acknowledging X immediately avoids any
    // risk of a webhook timeout (X may deactivate a webhook that repeatedly
    // fails to respond quickly) while the gating and any reply happen after.
    await ctx.scheduler.runAfter(0, internal.xBotActions.processMentions, { mentions })
  } else if (bare.length === 0 && unhandled.length === 0) {
    // Nothing recognised at all. This is the tripwire for the envelope
    // changing under us — pair it with the raw payload logged above.
    console.warn('X webhook event: no mentions extracted from this payload')
  }

  return new Response('ok', { status: 200 })
})

/**
 * Everything the bot needs about one mention, read straight from the
 * delivery. Deliberately complete: it is the *whole* input to
 * processMentions, which does not re-fetch the mention.
 *
 * `sourceTweetId` is required rather than optional because a mention that
 * replies to nothing never reaches processMentions — it is dropped in
 * receiveEvent above. `sourceAuthorHandle` stays optional because it is the
 * one field XAA may not carry: it depends on the replied-to user appearing
 * in `includes.users`, and XAA expansions are fixed by the server with no
 * way to request them. xBotActions resolves it with a lookup when absent.
 */
export type WebhookMention = {
  tweetId: string
  text: string
  authorHandle: string
  authorUserId: string
  sourceTweetId: string
  sourceAuthorHandle?: string
}

/**
 * Numeric strings only.
 *
 * Less load-bearing than it was under Account Activity, and worth saying why
 * rather than quietly relaxing it. A v1.1 tweet object carried every ID
 * twice — as a JSON number and as a string — because the values run past
 * 2^53, and the numbers arrived already rounded, so reading the wrong one
 * addressed a *neighbouring* post while logging a plausible ID. From the AAA
 * delivery of 2026-07-29: `"id": 2082585679297450200` against
 * `"id_str": "2082585679297450202"`.
 *
 * A v2 post object has no such pair — IDs are strings throughout — so the
 * hazard is gone. This stays as an assertion of that, not a workaround for
 * it: if a number ever appears where an ID belongs, it is dropped rather
 * than coerced, and the mention is skipped loudly instead of pointing
 * somewhere subtly wrong.
 */
function idString(value: unknown): string | undefined {
  return typeof value === 'string' && /^\d+$/.test(value) ? value : undefined
}

type Extraction = {
  /** Replies to a post, ready to gate. */
  mentions: WebhookMention[]
  /**
   * Recognised mentions that reply to nothing, so open no case. Their IDs
   * rather than their count: replies below them inherit the bot's handle,
   * and submissions.noteBareMentions records them so that inheritance is
   * recognisable later.
   */
  bare: string[]
  /** Event types delivered but not subscribed to. */
  unhandled: string[]
}

/**
 * Parses a delivery into fully-formed mentions, spending no X API calls.
 *
 * Trusting the payload is sound here specifically because the caller has
 * already verified X's HMAC over the raw body. These fields are X's own
 * assertions, not a submitter's, which is a stronger footing than the URL
 * parsing the web form has to rely on.
 *
 * Only the X Activity API envelope is understood — one event per delivery,
 * discriminated by `data.event_type` rather than by which key exists:
 *
 *     { data: { event_uuid, event_type, filter, tag, payload, includes } }
 *
 * `data` is read as either an object or a single-element array. X's event
 * reference shows an object and says nothing about batching, but its
 * subscription endpoints disagree with each other on exactly this point
 * (the quickstart returns `data` as an array where the reference returns an
 * object), so accepting both costs one line and removes a whole class of
 * silent no-op.
 *
 * Account Activity's `tweet_create_events` shape is deliberately no longer
 * read. Leaving it in would have meant a parser that silently kept working
 * off the old, expensive subscription if the new one failed to register —
 * which is precisely the outcome that needs to be loud.
 */
function extractMentions(payload: unknown): Extraction {
  const result: Extraction = { mentions: [], bare: [], unhandled: [] }
  if (!payload || typeof payload !== 'object') return result
  const root = payload as Record<string, unknown>
  const deliveries = Array.isArray(root.data) ? root.data : [root.data]

  for (const raw of deliveries) {
    if (!raw || typeof raw !== 'object') continue
    const event = raw as Record<string, unknown>

    const eventType = typeof event.event_type === 'string' ? event.event_type : ''
    if (eventType !== MENTION_EVENT) {
      if (eventType) result.unhandled.push(eventType)
      continue
    }

    const post = (event.payload ?? {}) as Record<string, unknown>
    const includes = (event.includes ?? {}) as Record<string, unknown>

    // The one place a handle can come from. XAA gives IDs on the post and
    // usernames only here, and there is no expansion parameter to widen it.
    const usernames = new Map<string, string>()
    for (const entry of Array.isArray(includes.users) ? includes.users : []) {
      if (!entry || typeof entry !== 'object') continue
      const user = entry as Record<string, unknown>
      const id = idString(user.id)
      const username = typeof user.username === 'string' ? user.username : undefined
      if (id && username) usernames.set(id, username)
    }

    const tweetId = idString(post.id)
    const authorUserId = idString(post.author_id)
    const text = typeof post.text === 'string' ? post.text : ''
    const authorHandle = authorUserId ? usernames.get(authorUserId) : undefined
    if (!tweetId || !authorUserId || !authorHandle) {
      // Skipped rather than guessed. Without the author's handle there is no
      // rate-limit key, no attribution and no case URL, and inventing one
      // from the ID would attribute a public case to the wrong account.
      console.warn(
        `X webhook event: ${MENTION_EVENT} missing id/author_id/username — skipped (id=${String(post.id)})`,
      )
      continue
    }

    // A submission is a reply associated with a source post (the rules §3).
    // `referenced_tweets` also carries quotes and retweets, so the type is
    // matched rather than the first entry taken.
    const referenced = Array.isArray(post.referenced_tweets) ? post.referenced_tweets : []
    let sourceTweetId: string | undefined
    for (const entry of referenced) {
      if (!entry || typeof entry !== 'object') continue
      const reference = entry as Record<string, unknown>
      if (reference.type === 'replied_to') {
        sourceTweetId = idString(reference.id)
        break
      }
    }
    if (!sourceTweetId) {
      result.bare.push(tweetId)
      continue
    }

    // May be absent, and that is the documented-but-unobserved part: the
    // replied-to user has to be in `includes.users` for this to resolve.
    // xBotActions buys it with a lookup when it is not, but only after every
    // free gate has passed, so a junk mention never costs the read.
    const sourceAuthorUserId = idString(post.in_reply_to_user_id)
    const sourceAuthorHandle = sourceAuthorUserId ? usernames.get(sourceAuthorUserId) : undefined

    result.mentions.push({
      tweetId,
      text,
      authorHandle,
      authorUserId,
      sourceTweetId,
      ...(sourceAuthorHandle ? { sourceAuthorHandle } : {}),
    })
  }

  return result
}
