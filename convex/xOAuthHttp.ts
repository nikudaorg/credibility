import { internal } from './_generated/api'
import { httpAction } from './_generated/server'
import { base64OfString, randomBase64Url, sha256Base64Url } from './lib/crypto'

/**
 * The OAuth 2.0 authorization-code flow, for the bot's own account.
 *
 * Why this exists at all, since the bot already holds OAuth 1.0a credentials
 * that never expire and need no browser: X classifies `post.mention.create`
 * as a *private* event, and its Activity API docs say private events require
 * the user to have authorized the app via OAuth 2.0. The subscription
 * endpoint nonetheless accepts OAuth 1.0a — it did, and returned a
 * subscription that listed correctly and then delivered nothing, over hours,
 * while a replay job proved X held no such event. This flow tests whether a
 * proper OAuth 2.0 grant is what the delivery side has been waiting for.
 *
 * Two HTTP actions rather than a CLI script because the redirect has to land
 * somewhere X will accept, and this deployment already has a public HTTPS
 * origin that X validates for the webhook. Registered in http.ts.
 *
 * Run once, from a browser signed in as the bot account:
 *
 *     https://<deployment>.convex.site/x/oauth/start?key=<BOT_API_KEY>
 *
 * PKCE throughout (RFC 7636). X requires it even for confidential clients,
 * and it is what makes the authorization code useless to anyone who
 * intercepts it without also holding the verifier.
 */

/** Enough to create the subscription and identify the account; offline for refresh. */
const SCOPES = ['tweet.read', 'users.read', 'offline.access']

function redirectUri(): string {
  return `${requiredSiteUrl()}/x/oauth/callback`
}

function requiredSiteUrl(): string {
  const value = process.env.CONVEX_SITE_URL
  if (!value) throw new Error('CONVEX_SITE_URL is not configured')
  return value.replace(/\/+$/, '')
}

/**
 * Guards both endpoints with the key that already guards /bot/submissions.
 *
 * Not ceremony: an unguarded `start` lets a stranger burn the pending table
 * and, worse, hand a victim a link that authorizes *their* X account into
 * this deployment's token row. The callback is guarded by `state` instead,
 * since X controls what it sends there.
 */
function authorized(request: Request): boolean {
  const expected = process.env.BOT_API_KEY
  if (!expected) return false
  const key = new URL(request.url).searchParams.get('key')
  return key === expected
}

export const oauthStart = httpAction(async (ctx, request) => {
  if (!authorized(request)) return new Response('unauthorized', { status: 401 })
  const clientId = process.env.X_OAUTH2_CLIENT_ID
  if (!clientId) return new Response('X_OAUTH2_CLIENT_ID is not configured', { status: 500 })

  const state = randomBase64Url()
  const codeVerifier = randomBase64Url(64)
  const codeChallenge = await sha256Base64Url(codeVerifier)
  await ctx.runMutation(internal.xOAuth.startPending, { state, codeVerifier })

  const authorize = new URL('https://x.com/i/oauth2/authorize')
  authorize.searchParams.set('response_type', 'code')
  authorize.searchParams.set('client_id', clientId)
  authorize.searchParams.set('redirect_uri', redirectUri())
  authorize.searchParams.set('scope', SCOPES.join(' '))
  authorize.searchParams.set('state', state)
  authorize.searchParams.set('code_challenge', codeChallenge)
  authorize.searchParams.set('code_challenge_method', 'S256')

  return Response.redirect(authorize.toString(), 302)
})

export const oauthCallback = httpAction(async (ctx, request) => {
  const url = new URL(request.url)
  const error = url.searchParams.get('error')
  if (error) {
    const description = url.searchParams.get('error_description') ?? ''
    console.error(`X OAuth2 authorization denied: ${error} ${description}`)
    return new Response(`Authorization failed: ${error} ${description}`, { status: 400 })
  }

  const code = url.searchParams.get('code')
  const state = url.searchParams.get('state')
  if (!code || !state) return new Response('Missing code or state', { status: 400 })

  // Consumes the row, so a replayed callback finds nothing.
  const codeVerifier = await ctx.runMutation(internal.xOAuth.takePending, { state })
  if (!codeVerifier) {
    console.error('X OAuth2 callback rejected: unknown, expired or already-used state')
    return new Response('Unknown or expired authorization. Start again.', { status: 400 })
  }

  const clientId = process.env.X_OAUTH2_CLIENT_ID
  const clientSecret = process.env.X_OAUTH2_CLIENT_SECRET
  if (!clientId) return new Response('X_OAUTH2_CLIENT_ID is not configured', { status: 500 })

  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    code,
    redirect_uri: redirectUri(),
    code_verifier: codeVerifier,
    client_id: clientId,
  })
  const headers: Record<string, string> = {
    'content-type': 'application/x-www-form-urlencoded',
  }
  // A confidential client authenticates with Basic; a public one sends only
  // client_id in the body. Which of the two an X app is depends on how it was
  // set up in the portal, so both are supported rather than assumed.
  if (clientSecret) {
    headers.authorization = `Basic ${base64OfString(`${clientId}:${clientSecret}`)}`
  }

  const response = await fetch('https://api.x.com/2/oauth2/token', {
    method: 'POST',
    headers,
    body: body.toString(),
  })
  const text = await response.text()
  if (!response.ok) {
    console.error(`X OAuth2 token exchange failed: HTTP ${response.status} ${text}`)
    return new Response(`Token exchange failed: HTTP ${response.status} ${text}`, { status: 502 })
  }

  let token: {
    access_token?: string
    refresh_token?: string
    expires_in?: number
    scope?: string
  }
  try {
    token = JSON.parse(text)
  } catch {
    return new Response('Token endpoint returned invalid JSON', { status: 502 })
  }
  if (!token.access_token) {
    return new Response('Token endpoint returned no access_token', { status: 502 })
  }

  const account = (process.env.X_BOT_USERNAME ?? '').replace(/^@/, '').toLowerCase()
  await ctx.runMutation(internal.xOAuth.storeToken, {
    account,
    accessToken: token.access_token,
    ...(token.refresh_token ? { refreshToken: token.refresh_token } : {}),
    expiresAt: Date.now() + (token.expires_in ?? 7200) * 1000,
  })

  // Scope is logged, the token is not. What X granted can differ from what
  // was asked for, and a missing scope is the first thing to check if the
  // subscription still fails after all this.
  console.log(`X OAuth2 token stored for @${account}; granted scopes: ${token.scope ?? '<none>'}`)
  return new Response(
    `Authorized @${account}. Granted scopes: ${token.scope ?? '<none>'}. You can close this tab.`,
    { status: 200, headers: { 'content-type': 'text/plain' } },
  )
})
