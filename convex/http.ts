import { httpRouter } from 'convex/server'
import { ConvexError } from 'convex/values'
import { httpAction } from './_generated/server'
import { internal } from './_generated/api'
import { caseUrl } from './lib/site'
import { timingSafeEqual } from './lib/crypto'
import { oauthCallback, oauthStart } from './xOAuthHttp'
import { crcChallenge, receiveEvent } from './xWebhookHttp'

const http = httpRouter()

/** The bot on X (xWebhookHttp.ts) — X's Challenge-Response Check, then events. */
http.route({ path: '/x/webhook', method: 'GET', handler: crcChallenge })
http.route({ path: '/x/webhook', method: 'POST', handler: receiveEvent })

/**
 * The bot's OAuth 2.0 grant (xOAuthHttp.ts). Run once from a browser signed
 * in as the bot account; `/x/oauth/callback` must be registered as a callback
 * URL on the X app or X refuses the redirect.
 */
http.route({ path: '/x/oauth/start', method: 'GET', handler: oauthStart })
http.route({ path: '/x/oauth/callback', method: 'GET', handler: oauthCallback })

/**
 * A refusal the submission gates *decided on*, as a response body — or null
 * for any other failure, which is ours and not the caller's.
 *
 * The distinction is the point. A ConvexError carrying a `{code, message}`
 * is a gate stating its verdict in words chosen for whoever hits it; every
 * other throw is a bug, an outage, or a validator, whose message was written
 * for a developer reading logs. Passing `error.message` through for both, as
 * this endpoint used to, published the second kind to the caller — and for
 * the first kind it did not even yield the sentence the gate wrote, because
 * a ConvexError's `message` is its `data` re-serialised, so a caller got a
 * JSON blob nested inside a JSON field rather than a reason.
 *
 * Only `code` and `message` are copied across, never `data` wholesale: what
 * a gate chose to say is a stable part of this endpoint, while anything else
 * a future gate attaches for internal use would be published here by
 * accident the day it is added.
 *
 * Nothing is collapsed here any more. An opted-out account and a suppressed
 * case used to reach this point as two codes that had to be merged so a
 * caller could not tell them apart; they now share one refusal at the source
 * (lib/cases.ts's PARTICIPATION_REFUSAL), which is the better place for it —
 * every channel inherits the guarantee instead of each boundary remembering
 * to re-apply it.
 */
function deliberateRefusal(error: unknown): { error: string; code: string } | null {
  if (!(error instanceof ConvexError) || typeof error.data !== 'object' || error.data === null) {
    return null
  }
  const { code, message } = error.data as { code?: unknown; message?: unknown }
  if (typeof code !== 'string' || typeof message !== 'string') return null
  return { error: message, code }
}

/**
 * Manual/fallback submission endpoint. The bot's primary path is now the
 * webhook above — this stays as a way to submit a case with a
 * pre-authenticated key without going through the web form, e.g. for
 * testing.
 *
 * Refusals come back as 400 with the gate's own sentence and a code
 * (`PARTICIPATION_EXCLUDED`, `POST_TOO_OLD`, a rate limit); anything else is
 * a 500 with nothing in it.
 *
 *   POST /bot/submissions
 *   headers: { "x-bot-key": <BOT_API_KEY> }
 *   body: { "sourceUrl": string, "submitterHandle": string }
 */
http.route({
  path: '/bot/submissions',
  method: 'POST',
  handler: httpAction(async (ctx, request) => {
    const key = request.headers.get('x-bot-key')
    const expected = process.env.BOT_API_KEY
    if (!key || !expected || !timingSafeEqual(key, expected)) {
      return Response.json({ error: 'unauthorized' }, { status: 401 })
    }
    let body: { sourceUrl?: string; submitterHandle?: string }
    try {
      body = await request.json()
    } catch {
      return Response.json({ error: 'invalid JSON body' }, { status: 400 })
    }
    if (!body.sourceUrl || !body.submitterHandle) {
      return Response.json({ error: 'sourceUrl and submitterHandle are required' }, { status: 400 })
    }
    try {
      const { caseId, visible } = await ctx.runMutation(internal.submissions.logFromBot, {
        sourceUrl: body.sourceUrl,
        submitterHandle: body.submitterHandle,
      })
      // No URL while the case waits for its author to be checked: it is not
      // public yet, and a link to it would only 404.
      return Response.json({
        caseId,
        ...(visible ? { caseUrl: caseUrl(caseId) } : { status: 'pending review' }),
      })
    } catch (error) {
      const refusal = deliberateRefusal(error)
      if (refusal) return Response.json(refusal, { status: 400 })
      // Anything else is this service failing, not the caller erring. Say so
      // with a 5xx — a 400 would tell an honest caller to stop retrying a
      // request that was fine — and say nothing more: an unplanned error's
      // message is written for us, not for a caller, and can carry a stack
      // frame, a document id, or a row's contents. It stays in the logs.
      console.error('POST /bot/submissions failed', error)
      return Response.json({ error: 'submission failed' }, { status: 500 })
    }
  }),
})

export default http
