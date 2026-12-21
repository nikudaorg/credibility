'use node'

import { ApiError, Client } from '@xdevplatform/xdk'
import { v } from 'convex/values'
import { internal } from './_generated/api'
import { type ActionCtx, internalAction } from './_generated/server'
import { base64OfString } from './lib/crypto'
import { notify, summarize } from './lib/observe'
import {
  botUsername,
  getXAppOnlyClient,
  getXClient,
  isDryRun,
  readsSuppressed,
  requiredEnv,
  xAppOnlyBearer,
} from './lib/xClient'

/**
 * The XDK-dependent half of the bot on X (the rules §3, §9). Split out from
 * xWebhookHttp.ts because Convex HTTP actions always run in the default
 * (non-Node) runtime, and the XDK needs Node's `crypto` — this file is
 * "use node" and only exports plain actions, invoked via the scheduler
 * from the HTTP layer rather than called directly.
 *
 * Reads from X only as a documented last resort. The mention arrives parsed
 * from the webhook (xWebhookHttp.ts) and every decision is made in one
 * mutation (submissions.logFromMention), so the XDK is needed to *write* —
 * the reply, and the one-time webhook registration. The single read below
 * exists because the X Activity API may omit the replied-to author's handle,
 * and it runs only after every gate has passed, which is what keeps a
 * rejected mention free of billable calls.
 */

/** Mirrors WebhookMention in xWebhookHttp.ts, as an argument validator. */
const mentionValidator = v.object({
  tweetId: v.string(),
  text: v.string(),
  authorHandle: v.string(),
  authorUserId: v.string(),
  sourceTweetId: v.string(),
  sourceAuthorHandle: v.optional(v.string()),
})

export const processMentions = internalAction({
  args: { mentions: v.array(mentionValidator) },
  returns: v.null(),
  handler: async (ctx, { mentions }) => {
    const bot = botUsername()
    // Lazily constructed: a batch that is entirely gated away needs no X
    // credentials at all, and getXClient throws when they are unset.
    let client: Client | undefined
    for (const mention of mentions) {
      try {
        const outcome = await ctx.runMutation(internal.submissions.logFromMention, {
          ...mention,
          botHandle: bot,
        })
        if (outcome === null) continue

        let text: string
        if (outcome.kind === 'reply') {
          text = outcome.text
        } else {
          // Every free gate has passed and this mention has earned a case,
          // but the delivery did not name the post it replies to. Buy the
          // handle, once.
          const handle = await resolveSourceAuthor(outcome.sourceTweetId)
          if (!handle) {
            // Dropped in silence rather than answered with an apology: the
            // rules give no automated "no", and a reply explaining an
            // internal lookup failure would be exactly that. The warning is
            // the record — if it appears on every reply mention rather than
            // occasionally, `includes.users` is not carrying the replied-to
            // user at all and xWebhookHttp's assumption needs revisiting.
            console.warn(
              `Mention ${mention.tweetId}: could not resolve the author of source post ${outcome.sourceTweetId} — no case opened, no reply sent`,
            )
            continue
          }
          console.log(
            `Mention ${mention.tweetId}: source post ${outcome.sourceTweetId} resolved by lookup to @${handle}`,
          )
          const reply = await ctx.runMutation(internal.submissions.completeMentionCase, {
            tweetId: mention.tweetId,
            authorHandle: mention.authorHandle,
            sourceTweetId: outcome.sourceTweetId,
            sourceAuthorHandle: handle,
            botHandle: bot,
          })
          // The lookup came back with the bot's own handle: this reply is
          // addressed to something the bot posted, so there is no claim
          // under it to log and nothing to answer.
          if (reply === null) continue
          text = reply
        }

        client ??= getXClient()
        await tryReply(client, mention.tweetId, text)
      } catch (error) {
        console.error(`Failed to handle mention ${mention.tweetId}:`, error)
        /**
         * The one place the whole inbound bot pipeline can fail silently.
         *
         * This catch is per-mention on purpose — one bad mention in a webhook
         * batch must not abandon the rest — which also means the action
         * finishes successfully however many mentions it dropped. Nothing
         * downstream ever learns, the scheduled job shows green, and the only
         * symptom is that someone who tagged the bot never got an answer.
         */
        await notify(ctx, {
          event: 'x.failure',
          level: 'error',
          message: `Mention ${mention.tweetId} from @${mention.authorHandle} was dropped: ${summarize(error)}`,
          group: 'mention',
          attributes: {
            tweet_id: mention.tweetId,
            author: mention.authorHandle,
            error: summarize(error, 1000),
          },
        })
      }
    }
    return null
  },
})

/**
 * The handle of a post's author, bought with one `GET /2/tweets`.
 *
 * The fallback for the one field the X Activity API does not reliably carry.
 * A delivered mention names the post it replies to by ID and its author by
 * ID, but the *handle* only appears if X happened to expand that user into
 * `includes.users` — and XAA fixes its expansions server-side, with no
 * parameter to widen them. A case URL needs the handle, so when it is
 * missing it is fetched rather than inferred from the ID, which keeps the
 * attribution X's own assertion rather than ours.
 *
 * Returns undefined rather than throwing on every failure mode — a deleted
 * or protected source post, a dry-run deployment, an X outage. The caller
 * treats all of them the same way, as silence, so distinguishing them here
 * would only move the decision without changing it.
 *
 * Raw `fetch` rather than the XDK for the same reason as xContextActions:
 * this needs `expansions` and `user.fields` passed through unchanged, and
 * hand-building that query is clearer than discovering which SDK surface
 * forwards them.
 */
async function resolveSourceAuthor(tweetId: string): Promise<string | undefined> {
  if (readsSuppressed()) {
    // Billable, so gated with the other reads rather than with the reply.
    // A deployment that suppresses reads therefore drops the mentions that
    // need this; that is the intended trade, and this line is here so it
    // does not read as a parse failure in the log.
    console.log(`[reads suppressed] skipped source-author lookup for post ${tweetId}`)
    return undefined
  }
  try {
    const url = new URL('https://api.x.com/2/tweets')
    url.searchParams.set('ids', tweetId)
    url.searchParams.set('expansions', 'author_id')
    url.searchParams.set('user.fields', 'username')
    const response = await fetch(url, {
      headers: { authorization: `Bearer ${await xAppOnlyBearer()}` },
      signal: AbortSignal.timeout(20_000),
    })
    if (!response.ok) {
      throw new Error(`HTTP ${response.status} ${await response.text()}`)
    }
    const body = (await response.json()) as {
      data?: Array<{ id: string; author_id?: string }>
      includes?: { users?: Array<{ id: string; username?: string }> }
    }
    const post = body.data?.find((entry) => entry.id === tweetId)
    if (!post?.author_id) return undefined
    return body.includes?.users?.find((user) => user.id === post.author_id)?.username
  } catch (error) {
    console.error(`Source-author lookup failed for post ${tweetId}:`, error)
    return undefined
  }
}

async function tryReply(client: Client, tweetId: string, text: string): Promise<void> {
  // The one publicly visible write in the pipeline, so the one thing
  // X_DRY_RUN gates (lib/xClient.ts). Logging the intended text keeps the
  // reply wording itself reviewable in the Convex logs.
  if (isDryRun()) {
    console.log(`[X_DRY_RUN] suppressed reply to ${tweetId}: ${text}`)
    return
  }
  try {
    // camelCase since the 0.6.6 SDK: request bodies are recursively
    // snake-cased on the way out (`transformKeysToSnake`), so this reaches X
    // as `in_reply_to_tweet_id`. 0.5.0 took the snake_case form directly.
    await client.posts.create({ text, reply: { inReplyToTweetId: tweetId } })
  } catch (error) {
    console.error(`Failed to reply to ${tweetId}:`, error)
  }
}

/**
 * Re-throws an XDK ApiError with X's own explanation attached.
 *
 * ApiError carries the parsed response body on `.data`, but its `message` is
 * only "HTTP <status>: <statusText>" — so an unwrapped failure surfaces as a
 * bare `HTTP 503: Service Unavailable` and discards the one part that says
 * why. For webhook registration that ambiguity is expensive: a 503 there can
 * mean X is briefly down, that the account lacks the entitlement, or that X
 * could not validate the URL it was handed, and those have nothing in common
 * as fixes.
 */
async function withXErrorDetail<T>(what: string, call: () => Promise<T>): Promise<T> {
  try {
    return await call()
  } catch (error) {
    if (error instanceof ApiError) {
      const detail = error.data === undefined ? '<empty body>' : JSON.stringify(error.data)
      throw new Error(`${what} failed — HTTP ${error.status} ${error.statusText}: ${detail}`)
    }
    throw error
  }
}

/**
 * Reads a webhook config out of a create or list response.
 *
 * Exists because the SDK's types were wrong here in 0.5.0, and wrong in the
 * way that costs the most: `WebhookConfigCreateResponse` declared `id`, `url`
 * and `valid` at the top level, but X returns them nested under `data`. So
 * `webhook.id` typechecked cleanly and was `undefined` at runtime — thrown
 * *after* the webhook had been created, orphaning it against a cap of one.
 *
 * 0.6.6 fixes the declaration (`CreateWebhooksResponse.data`), so this is no
 * longer working around a live bug. It stays because reading both shapes is
 * what made the upgrade a non-event, and that property is worth more than
 * the four lines it costs.
 */
function readWebhookConfig(
  response: unknown,
): { id: string; url: string; valid: boolean } | null {
  const outer = (response ?? {}) as Record<string, unknown>
  const inner = (outer.data ?? outer) as Record<string, unknown>
  const { id, url } = inner
  if (typeof id !== 'string' || !id) return null
  return { id, url: typeof url === 'string' ? url : '', valid: Boolean(inner.valid) }
}

/** The one event type this bot subscribes to. Mirrors xWebhookHttp.ts. */
const MENTION_EVENT = 'post.mention.create'

/**
 * Adopts an OAuth 2.0 token minted by hand in X's developer portal.
 *
 * The portal offers "generate an access token and refresh token for your own
 * account", which produces exactly the credential the authorization-code
 * flow in xOAuthHttp.ts produces, without the browser round trip. When the
 * app owner *is* the bot, that is strictly less work, so it is supported.
 *
 * The check below is the point of this action rather than an afterthought.
 * The portal mints a token for whichever account is signed in, which need not
 * be the bot — and a token belonging to the wrong user fails in the worst
 * available way: `createSubscription` accepts it, the subscription lists
 * correctly, and no event ever arrives, because the grant does not cover the
 * user the filter names. That is indistinguishable from the failure already
 * being investigated, so it is verified up front against X rather than
 * assumed, and the token is refused if it speaks for anyone else.
 *
 * Set the values first, then run this:
 *
 *     npx convex env set X_OAUTH2_ACCESS_TOKEN  '<token>'   --prod
 *     npx convex env set X_OAUTH2_REFRESH_TOKEN '<refresh>' --prod
 *     npx convex run xBotActions:adoptOAuth2Token --prod
 *
 * Copied into the database rather than read from the environment on each
 * use, because refreshing rotates both halves and an env var cannot be
 * rewritten from inside a function — leaving it in the environment would
 * work until the first refresh and then quietly serve a spent token.
 */
export const adoptOAuth2Token = internalAction({
  args: {},
  returns: v.object({ account: v.string(), userId: v.string(), scope: v.string() }),
  handler: async (ctx) => {
    const accessToken = requiredEnv('X_OAUTH2_ACCESS_TOKEN')
    const refreshToken = process.env.X_OAUTH2_REFRESH_TOKEN
    const expected = botUsername()

    const client = new Client({ accessToken })
    const me = await withXErrorDetail('users.getMe', () => client.users.getMe())
    const username = me.data?.username?.toLowerCase()
    const userId = me.data?.id
    if (!username || !userId) {
      throw new Error(`users.getMe returned no identity: ${JSON.stringify(me)}`)
    }
    if (username !== expected) {
      throw new Error(
        `This token belongs to @${username}, but the bot is @${expected}. A subscription made with it would be accepted and would never deliver. Generate the token while signed in as @${expected}.`,
      )
    }

    await ctx.runMutation(internal.xOAuth.storeToken, {
      account: expected,
      accessToken,
      ...(refreshToken ? { refreshToken } : {}),
      // The portal does not say how long it has left, and X issues two hours.
      // Assuming an hour makes the first refresh early rather than late,
      // which fails safe: an unnecessary refresh costs nothing, a late one
      // costs a 401 in the middle of the thing being tested.
      expiresAt: Date.now() + 60 * 60 * 1000,
    })
    if (!refreshToken) {
      console.warn(
        'No X_OAUTH2_REFRESH_TOKEN set — this grant will stop working when the access token expires and cannot renew itself.',
      )
    }
    console.log(`Adopted an OAuth 2.0 token for @${username} (user ID ${userId})`)
    return { account: username, userId, scope: '<portal-generated>' }
  },
})

/**
 * Checks what the stored OAuth 2.0 grant can actually do.
 *
 * Exists because a token's scopes are otherwise invisible here. The portal
 * hands over an access token with no scope list attached, so
 * `adoptOAuth2Token` records a placeholder — and a grant missing `tweet.read`
 * would fail in the now-familiar way: the subscription is accepted, lists
 * correctly, and delivers nothing. That is indistinguishable from every other
 * failure investigated tonight, so it is worth one call to separate.
 *
 * Probes by doing rather than by asking, since X exposes no introspection
 * endpoint: `users.getMe` needs `users.read`, and reading any public post
 * needs `tweet.read`. A scope that is absent comes back as a 403 naming it.
 */
export const probeOAuth2Scopes = internalAction({
  args: { tweetId: v.string() },
  returns: v.object({ usersRead: v.string(), tweetRead: v.string() }),
  handler: async (ctx, { tweetId }) => {
    const client = await oauth2Client(ctx)
    if (!client) throw new Error('No OAuth 2.0 grant stored — run adoptOAuth2Token first.')

    const describe = async (call: () => Promise<unknown>): Promise<string> => {
      try {
        await call()
        return 'ok'
      } catch (error) {
        if (error instanceof ApiError) {
          return `HTTP ${error.status}: ${JSON.stringify(error.data)}`
        }
        return error instanceof Error ? error.message : String(error)
      }
    }

    const usersRead = await describe(() => client.users.getMe())
    const tweetRead = await describe(() => client.posts.getById(tweetId))
    console.log(`OAuth 2.0 scope probe — users.read: ${usersRead} | tweet.read: ${tweetRead}`)
    return { usersRead, tweetRead }
  },
})

/**
 * A client speaking as the bot via OAuth 2.0, or undefined if never authorized.
 *
 * The credential X's docs actually ask for on private events like
 * `post.mention.create`. Built from the stored grant (xOAuthHttp.ts), and
 * refreshed in place when it is close to expiry — X issues two-hour access
 * tokens, so anything that only worked at authorization time would appear to
 * work once and then fail mysteriously the same afternoon.
 *
 * Only `accessToken` is set on the client, deliberately. The SDK picks an
 * endpoint's auth scheme from what it has available, so a client also
 * holding a bearer or OAuth1 credential could satisfy `POST
 * /2/activity/subscriptions` with the wrong one and reproduce the exact
 * failure this is meant to rule out.
 */
async function oauth2Client(ctx: ActionCtx): Promise<Client | undefined> {
  const account = botUsername()
  const stored = await ctx.runQuery(internal.xOAuth.getToken, { account })
  if (!stored) return undefined

  let accessToken = stored.accessToken
  if (stored.expiresAt < Date.now() + 60_000) {
    if (!stored.refreshToken) {
      throw new Error(
        `The OAuth 2.0 token for @${account} expired and no refresh token was stored — re-run /x/oauth/start (with offline.access granted).`,
      )
    }
    accessToken = await refreshOAuth2(ctx, account, stored.refreshToken)
  }
  return new Client({ accessToken })
}

/** Exchanges a refresh token for a new access token, and stores the result. */
async function refreshOAuth2(
  ctx: ActionCtx,
  account: string,
  refreshToken: string,
): Promise<string> {
  const clientId = requiredEnv('X_OAUTH2_CLIENT_ID')
  const clientSecret = process.env.X_OAUTH2_CLIENT_SECRET
  const headers: Record<string, string> = {
    'content-type': 'application/x-www-form-urlencoded',
  }
  if (clientSecret) {
    headers.authorization = `Basic ${base64OfString(`${clientId}:${clientSecret}`)}`
  }
  const response = await fetch('https://api.x.com/2/oauth2/token', {
    method: 'POST',
    headers,
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
      client_id: clientId,
    }).toString(),
  })
  const text = await response.text()
  if (!response.ok) {
    throw new Error(`OAuth 2.0 refresh failed: HTTP ${response.status} ${text}`)
  }
  const token = JSON.parse(text) as {
    access_token?: string
    refresh_token?: string
    expires_in?: number
    scope?: string
  }
  if (!token.access_token) throw new Error(`OAuth 2.0 refresh returned no access_token: ${text}`)

  // X rotates the refresh token on use, so the old one is spent — storing the
  // new pair is not bookkeeping, it is what keeps the next refresh possible.
  await ctx.runMutation(internal.xOAuth.storeToken, {
    account,
    accessToken: token.access_token,
    ...(token.refresh_token ? { refreshToken: token.refresh_token } : {}),
    expiresAt: Date.now() + (token.expires_in ?? 7200) * 1000,
  })
  console.log(`Refreshed the OAuth 2.0 token for @${account}`)
  return token.access_token
}

/**
 * What X thinks is registered, read-only.
 *
 * Exists because the failure it diagnoses is invisible from this side: when a
 * mention produces no `X webhook event:` line at all, the delivery never
 * arrived, so nothing in the logs distinguishes "X is not sending" from "X is
 * sending somewhere else". Both look exactly like an idle bot.
 *
 * Reads only — `webhooks.get` and `activity.getSubscriptions` — so it is safe
 * to run against production whenever the bot goes quiet. Costs a couple of
 * billable calls and changes nothing.
 */
export const inspectWebhook = internalAction({
  args: {},
  returns: v.object({
    webhooks: v.array(v.object({ id: v.string(), url: v.string(), valid: v.boolean() })),
    subscriptions: v.array(
      v.object({
        subscriptionId: v.string(),
        eventType: v.string(),
        userId: v.string(),
        webhookId: v.string(),
        tag: v.string(),
      }),
    ),
  }),
  handler: async () => {
    const appOnly = await getXAppOnlyClient()
    const listed = await withXErrorDetail('webhooks.get', () => appOnly.webhooks.get())
    const webhooks = (listed.data ?? [])
      .map(readWebhookConfig)
      .filter((w): w is { id: string; url: string; valid: boolean } => w !== null)

    // User-context, matching the credentials the subscription was created
    // with: an app-only listing does not see another principal's private
    // subscriptions, so reading this half app-only would report an empty set
    // and look exactly like the bug being chased.
    const subs = await withXErrorDetail('activity.getSubscriptions', () =>
      getXClient().activity.getSubscriptions(),
    )
    const subscriptions = (subs.data ?? []).map((s) => ({
      subscriptionId: s.subscriptionId ?? '',
      eventType: s.eventType ?? '',
      userId: s.filter?.userId ?? '',
      webhookId: s.webhookId ?? '',
      tag: s.tag ?? '',
    }))

    console.log('X webhooks:', JSON.stringify(webhooks))
    console.log('X activity subscriptions:', JSON.stringify(subscriptions))
    return { webhooks, subscriptions }
  },
})

/**
 * Deletes a webhook registration, so a fresh one can take its place.
 *
 * The cap is one webhook per account, which is why this exists as its own
 * step rather than as a flag on setupWebhook: the slot has to be empty
 * before it can be refilled, and doing both inside one function would make a
 * transient failure between them look like an ordinary error while actually
 * having left the account with no webhook at all. Separated, the recovery is
 * obvious — run setupWebhook.
 *
 * App-only, like the create it undoes.
 */
export const deleteWebhook = internalAction({
  args: { webhookId: v.string() },
  returns: v.boolean(),
  handler: async (_ctx, { webhookId }) => {
    const appOnly = await getXAppOnlyClient()
    const result = await withXErrorDetail('webhooks.delete', () => appOnly.webhooks.delete(webhookId))
    console.log(`Deleted X webhook ${webhookId}: ${JSON.stringify(result)}`)
    return true
  },
})

/**
 * Ask X to re-send everything it has for this webhook over a time window.
 *
 * The last diagnostic available when a mention produces no delivery at all.
 * X replays "all events delivered **or attempted to be delivered**" over up
 * to the past 24 hours, so the two outcomes are not symmetric and it is worth
 * being clear which one this can settle:
 *
 *   Something arrives — conclusive. The event existed and X tried to send it,
 *     so the fault is on our side of the wire.
 *   Nothing arrives — ambiguous. Either X never matched the event to our
 *     subscription, or it matched and was dropped before any attempt. X does
 *     not document whether a zero-attempt drop counts as "attempted".
 *
 * Dates are `yyyymmddhhmm`, UTC, both inclusive. App-only, notably *not*
 * user context — a third credential rule for a third endpoint on this same
 * webhook, which is by now the pattern rather than the exception.
 */
export const replayWebhook = internalAction({
  args: { webhookId: v.string(), fromDate: v.string(), toDate: v.string() },
  returns: v.string(),
  handler: async (_ctx, { webhookId, fromDate, toDate }) => {
    const appOnly = await getXAppOnlyClient()
    const result = await withXErrorDetail('webhooks.createWebhookReplayJob', () =>
      appOnly.webhooks.createWebhookReplayJob({ webhookId, fromDate, toDate }),
    )
    console.log('Replay job:', JSON.stringify(result))
    return result.data?.jobId ?? ''
  },
})

/**
 * Force X to re-run its Challenge-Response Check against our endpoint.
 *
 * The other half of diagnosing a silent bot. `inspectWebhook` says what X
 * has recorded; this says whether X can still *reach* what it recorded, right
 * now, rather than whenever it last checked. A success puts a matching
 * `GET /x/webhook` in the logs within seconds, which is the proof that the
 * transport is live — and therefore that a missing event was never sent,
 * rather than sent and lost.
 *
 * Cheap and safe to re-run: X performs this check on its own schedule
 * anyway, roughly every 30 minutes for a webhook it has not validated in the
 * past 24 hours.
 */
export const revalidateWebhook = internalAction({
  args: { webhookId: v.string() },
  returns: v.boolean(),
  handler: async (_ctx, { webhookId }) => {
    const appOnly = await getXAppOnlyClient()
    const result = await withXErrorDetail('webhooks.validate', () =>
      appOnly.webhooks.validate(webhookId),
    )
    console.log('CRC revalidation result:', JSON.stringify(result))
    return true
  },
})

/**
 * One-time setup: register this deployment's webhook URL with X and
 * subscribe the bot's account to mentions of itself. Run once from the
 * Convex dashboard's function runner (or
 * `npx convex run xBotActions:setupWebhook`) after the env vars below are
 * set — not on any schedule.
 *
 * The URL is built from CONVEX_SITE_URL, not SITE_URL: `/x/webhook` is a
 * Convex HTTP action (http.ts), served from this deployment's
 * `*.convex.site` origin, not from the Next.js frontend. Convex supplies
 * CONVEX_SITE_URL automatically, so this needs no configuration — but
 * pointing X at the frontend origin instead would register a URL that 404s
 * and fail X's CRC check.
 *
 * Subscribes through the X Activity API rather than Account Activity, which
 * is the whole point of the change and is a billing decision more than a
 * technical one. Account Activity offered exactly one subscription shape,
 * `subscriptions/all`, which delivered every follow, unfollow, block, mute
 * and DM the account received — each of them billed on pay-per-use, at up to
 * twice what a mention costs, and every one of them discarded unread by
 * xWebhookHttp. XAA subscribes per event type, so nothing but
 * `post.mention.create` is delivered and nothing but mentions is paid for.
 *
 * Re-runnable by design, in both halves: an existing webhook for this URL is
 * reused rather than recreated, and an existing matching subscription is
 * left alone. That matters more here than it looks, because the two halves
 * can fail independently and the webhook slot is scarce.
 */
export const setupWebhook = internalAction({
  args: { recreateSubscription: v.optional(v.boolean()) },
  returns: v.object({
    webhookId: v.string(),
    valid: v.boolean(),
    botUserId: v.string(),
    subscriptionId: v.string(),
    accountActivityRemoved: v.boolean(),
    usedOAuth2: v.boolean(),
  }),
  handler: async (ctx, { recreateSubscription }) => {
    const webhookUrl = `${requiredEnv('CONVEX_SITE_URL').replace(/\/+$/, '')}/x/webhook`
    const bot = botUsername()
    console.log(`Setting up X webhook for: ${webhookUrl}`)

    // App-only for the registration and the username lookup, user-context
    // for the subscription — each endpoint rejects the other's credentials.
    // lib/xClient.ts explains why, including the fake 503 that OAuth1 draws
    // from POST /2/webhooks.
    const appOnly = await getXAppOnlyClient()

    // XAA filters by numeric user ID, where Account Activity implicitly
    // subscribed whoever the OAuth1 token belonged to. Resolved here rather
    // than added as an env var: it is derivable from X_BOT_USERNAME, which
    // is already required, and a second variable naming the same account is
    // one more thing to get out of sync.
    const users = await withXErrorDetail('users.getByUsernames', () =>
      appOnly.users.getByUsernames([bot]),
    )
    const botUserId = users.data?.find((u) => u.username?.toLowerCase() === bot)?.id
    if (!botUserId) {
      throw new Error(`Could not resolve a user ID for @${bot}: ${JSON.stringify(users)}`)
    }
    console.log(`Bot account @${bot} is user ID ${botUserId}`)

    // Look before creating. The cap is 1 webhook on pay-per-use, so a blind
    // create cannot recover from a half-finished run: the registration
    // already holds the only slot, and a second create fails on the cap
    // forever. That is not hypothetical — it is how this function first
    // behaved. Reusing a registration for the same URL makes it re-runnable,
    // which is what lets the subscription step be retried on its own.
    const listed = await withXErrorDetail('webhooks.get', () => appOnly.webhooks.get())
    let config = (listed.data ?? [])
      .map(readWebhookConfig)
      .find((w) => w !== null && w.url === webhookUrl)

    if (config) {
      console.log(`Reusing existing X webhook ${config.id} (valid=${config.valid})`)
    } else {
      const created = await withXErrorDetail('webhooks.create', () =>
        appOnly.webhooks.create({ url: webhookUrl }),
      )
      config = readWebhookConfig(created)
      if (!config) {
        throw new Error(`webhooks.create returned no usable id: ${JSON.stringify(created)}`)
      }
      console.log(`X webhook registered: ${config.id} (valid=${config.valid})`)
    }

    // User-context: post.mention.create is one of XAA's private event types,
    // so it needs a token belonging to the account being subscribed rather
    // than an app-only bearer.
    //
    // OAuth 2.0 when the bot has been authorized, OAuth 1.0a otherwise. Both
    // are listed as acceptable by the endpoint and both are accepted by it —
    // but only OAuth 2.0 is what the docs describe for private events, and a
    // subscription created over OAuth 1.0a was observed to list correctly and
    // deliver nothing. Preferring OAuth 2.0 is therefore not a style choice.
    const oauth2 = await oauth2Client(ctx)
    const userContext = oauth2 ?? getXClient()
    if (!oauth2) {
      console.warn(
        'No OAuth 2.0 grant stored — subscribing over OAuth 1.0a, which X accepts but has not been observed to deliver private events. Authorize via /x/oauth/start.',
      )
    }

    const existing = await withXErrorDetail('activity.getSubscriptions', () =>
      userContext.activity.getSubscriptions(),
    )
    // Matched on event type and user only, deliberately not on webhook. A
    // subscription whose webhook has been deleted still exists and still
    // names the bot; filtering by the *current* webhook id would hide those
    // orphans from the cleanup below and slowly accumulate them.
    const matching = (existing.data ?? []).filter(
      (s) => s.eventType === MENTION_EVENT && s.filter?.userId === botUserId,
    )
    const reusable = matching.find((s) => s.webhookId === config.id)

    // Re-creating matters when the credential changes. A subscription carries
    // the authorization it was made with, so one created over OAuth 1.0a is
    // not upgraded by later authorizing over OAuth 2.0 — it has to be
    // replaced, or the reuse path below would silently keep the dead one.
    if (recreateSubscription && matching.length > 0) {
      const ids = matching.map((s) => s.subscriptionId).filter((id): id is string => Boolean(id))
      // App-only, like Account Activity's delete and unlike this product's
      // own create. Three endpoints on two subscription resources, three
      // different credential rules — reading the list needs user context,
      // deleting from it needs app-only, and creating into it needs user
      // context again. Each one was found by being refused.
      await withXErrorDetail('activity.deleteSubscriptionsByIds', () =>
        appOnly.activity.deleteSubscriptionsByIds(ids),
      )
      console.log(`Deleted ${ids.length} existing ${MENTION_EVENT} subscription(s): ${ids.join(', ')}`)
      matching.length = 0
    }

    const already = recreateSubscription ? undefined : reusable

    let subscriptionId: string
    if (already?.subscriptionId) {
      subscriptionId = already.subscriptionId
      console.log(`Reusing existing ${MENTION_EVENT} subscription ${subscriptionId}`)
    } else {
      const created = await withXErrorDetail('activity.createSubscription', () =>
        userContext.activity.createSubscription({
          eventType: MENTION_EVENT,
          filter: { userId: botUserId },
          tag: 'log-this-call mentions',
          webhookId: config.id,
        }),
      )
      subscriptionId = created.data?.subscription?.subscriptionId ?? ''
      if (!subscriptionId) {
        throw new Error(
          `activity.createSubscription returned no subscription id: ${JSON.stringify(created)}`,
        )
      }
      console.log(`${MENTION_EVENT} subscription created: ${subscriptionId}`)
    }

    // Retire the Account Activity subscription, which is the half of the
    // migration that actually stops the spending — leaving it in place would
    // keep every follow and DM being delivered and billed alongside the
    // mentions now arriving twice.
    //
    // App-only, and this one cost a failed run to learn: Account Activity's
    // subscription endpoints do not agree with each other on credentials.
    // Creating a subscription was user-context only, because it subscribed
    // *the authenticated user*; deleting one is app-only, and answers OAuth1
    // with `Required: BearerToken. Available: oauth1`. The reflex to reuse
    // the client that created a resource to destroy it is wrong here.
    //
    // Deliberately not fatal. On a deployment that never had one, or that
    // has already been migrated, X answers with a 404-shaped error and there
    // is nothing to do about it; failing the run there would make this
    // function non-re-runnable for no gain, and the XAA subscription above
    // is already live by this point. The returned `accountActivityRemoved`
    // is what to check — false means the old subscription may still be
    // delivering, and still billing.
    let accountActivityRemoved = false
    try {
      await withXErrorDetail('accountActivity.deleteSubscription', () =>
        appOnly.accountActivity.deleteSubscription(config.id, botUserId),
      )
      accountActivityRemoved = true
      console.log('Account Activity subscription deleted — mentions only from here')
    } catch (error) {
      console.warn(
        'No Account Activity subscription was removed (already gone, or never created):',
        error instanceof Error ? error.message : error,
      )
    }

    return {
      webhookId: config.id,
      valid: config.valid,
      botUserId,
      subscriptionId,
      accountActivityRemoved,
      usedOAuth2: Boolean(oauth2),
    }
  },
})
