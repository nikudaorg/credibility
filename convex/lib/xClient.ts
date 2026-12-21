'use node'

import { Client, OAuth1, type ClientConfig, type OAuth1Config } from '@xdevplatform/xdk'

export function requiredEnv(name: string): string {
  const value = process.env[name]
  if (!value) throw new Error(`${name} is not configured`)
  return value
}

/**
 * One client, OAuth 1.0a user-context. Its only remaining use in the mention
 * pipeline is posting the reply — the read it also used to serve is gone,
 * since the webhook delivery carries the whole mention.
 *
 * OAuth 1.0a rather than OAuth2 because it needs no interactive
 * authorization step and no refresh-token flow: the access token/secret pair
 * generated once in the developer portal doesn't expire, which is what an
 * unattended backend bot needs. Still required for the subscription call,
 * which is user-context only — see getXAppOnlyClient for the other half.
 */
export function getXClient(): Client {
  const oauth1Config: OAuth1Config = {
    apiKey: requiredEnv('X_API_CONSUMER_KEY'),
    apiSecret: requiredEnv('X_API_CONSUMER_SECRET'),
    accessToken: requiredEnv('X_ACCESS_TOKEN'),
    accessTokenSecret: requiredEnv('X_ACCESS_TOKEN_SECRET'),
    // Required by the type but unused here: only the interactive
    // request-token flow needs a callback, and this bot always uses a
    // pre-generated access token/secret instead of that flow.
    callback: 'https://logthiscall.com',
  }
  const config: ClientConfig = { oauth1: new OAuth1(oauth1Config) }
  return new Client(config)
}

/**
 * Cached across calls within an isolate: the token is derived from static
 * credentials and app-only bearers do not expire (regenerating the consumer
 * secret is what invalidates them), so re-minting per call would just buy a
 * billable request on pay-per-use for an identical string.
 */
let cachedAppOnlyBearer: string | undefined

/**
 * A client authenticated app-only, for the webhook *management* surface.
 *
 * Separate from getXClient because the two halves of setupWebhook genuinely
 * need different credentials, and neither works for the other:
 *
 *   POST /2/webhooks  — rejects OAuth 1.0a. Its spec lists UserToken as
 *     acceptable, but X answers an OAuth1-signed request with a bare
 *     `503 Service Unavailable` and no problem type, which reads as an
 *     outage rather than an auth error. Its sibling reads are blunter:
 *     `Required: BearerToken. Available: oauth1`.
 *
 *   POST /2/activity/subscriptions — the reverse, for the event this bot
 *     wants. The endpoint accepts an app-only bearer in general, but only
 *     for XAA's *public* event types; `post.mention.create` is one of its
 *     private ones, which are scoped to a consenting user. App-only has no
 *     user to speak for, so this needs OAuth1. Confirmed live on
 *     2026-07-31, which was the open question in the XAA migration.
 *
 *   DELETE /2/account_activity/.../subscriptions/{userId}/all — app-only,
 *     even though *creating* the same subscription was user-context only.
 *     The two halves of one resource genuinely disagree, and X says so
 *     plainly when you get it wrong: `Required: BearerToken. Available:
 *     oauth1`. Do not infer one endpoint's credentials from its sibling's.
 *
 * Hence two clients rather than one holding both credentials: which one the
 * SDK would pick for an endpoint accepting either is not something to leave
 * to selection order, given one of the two choices fails as a fake 503.
 *
 * The token is minted here rather than configured, because it is derivable
 * from the consumer key/secret already required above — an X_BEARER_TOKEN
 * env var would be a third thing to keep in sync for no gain. The SDK's
 * OAuth2 helper only implements the interactive authorization-code flow, so
 * the client_credentials exchange is done directly.
 */
async function appOnlyBearer(): Promise<string> {
  if (cachedAppOnlyBearer) return cachedAppOnlyBearer
  // X specifies URL-encoding each half before base64, which is a no-op for
  // the credentials it currently issues but wrong to rely on staying so.
  const key = encodeURIComponent(requiredEnv('X_API_CONSUMER_KEY'))
  const secret = encodeURIComponent(requiredEnv('X_API_CONSUMER_SECRET'))
  const basic = Buffer.from(`${key}:${secret}`).toString('base64')
  const response = await fetch('https://api.x.com/oauth2/token', {
    method: 'POST',
    headers: {
      authorization: `Basic ${basic}`,
      'content-type': 'application/x-www-form-urlencoded;charset=UTF-8',
    },
    body: 'grant_type=client_credentials',
  })
  if (!response.ok) {
    throw new Error(
      `Could not mint an app-only bearer token: HTTP ${response.status} ${await response.text()}`,
    )
  }
  const json = (await response.json()) as { access_token?: string }
  if (!json.access_token) {
    throw new Error('Bearer token response contained no access_token')
  }
  cachedAppOnlyBearer = json.access_token
  return cachedAppOnlyBearer
}

export async function getXAppOnlyClient(): Promise<Client> {
  return new Client({ bearerToken: await appOnlyBearer() })
}

/**
 * The app-only bearer itself, for the one read that is done with `fetch`
 * rather than the SDK: the post-context lookup in xContextActions.ts needs
 * `expansions` and `tweet.fields` on a batch `GET /2/tweets`, and hand-building
 * that query is clearer than discovering which SDK surface passes those
 * through unchanged. Shares the cache above, so it costs no extra token call.
 */
export async function xAppOnlyBearer(): Promise<string> {
  return appOnlyBearer()
}

export function botUsername(): string {
  return requiredEnv('X_BOT_USERNAME').replace(/^@/, '').toLowerCase()
}

function envIsTrue(name: string): boolean {
  const value = (process.env[name] ?? '').trim().toLowerCase()
  return value === '1' || value === 'true' || value === 'yes'
}

/**
 * Whether to suppress the X calls that are *publicly visible*.
 *
 * One caller: `tryReply` in xBotActions.ts, the only thing in the pipeline
 * that puts words on the timeline under the bot's name.
 *
 * Deliberately defaults to OFF. An absent value has to mean "post
 * normally", since the alternative — defaulting to suppressed — would let a
 * forgotten variable silently mute the bot in production, which is a much
 * worse failure than a noisy one. The price is that a fresh dev deployment
 * can post until you set this, so setting X_DRY_RUN=1 is step one of dev
 * setup rather than something to remember later.
 */
export function isDryRun(): boolean {
  return envIsTrue('X_DRY_RUN')
}

/**
 * Whether to suppress the X calls that are *billable but invisible*.
 *
 * Split from isDryRun because one flag was doing two jobs, and the seam
 * showed the first time a real case reached the panel: the post-context
 * lookup was suppressed alongside the reply, so the researchers were asked
 * to interpret a post whose text nobody had fetched, and correctly concluded
 * that the claim was unrecoverable. The deployment was not misconfigured —
 * it was configured to be silent, and silence had been made to imply
 * blindness.
 *
 * Two callers, both reads: the post-context lookup in xContextActions.ts,
 * billable per case and cached, and `resolveSourceAuthor` in xBotActions.ts,
 * which buys a replied-to author's handle when the delivery omits it.
 *
 * Defaults to following X_DRY_RUN, so nothing about an existing deployment
 * changes by upgrading. Setting X_ALLOW_READS re-enables reads on their own,
 * which is the pre-release configuration worth naming: the bot listens,
 * researches and drafts against real posts, and still cannot say a word in
 * public. It costs X reads, so it is opt-in rather than the default.
 */
export function readsSuppressed(): boolean {
  return isDryRun() && !envIsTrue('X_ALLOW_READS')
}
