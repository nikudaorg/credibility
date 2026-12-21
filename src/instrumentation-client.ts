/**
 * Sentry in the browser.
 *
 * The forms are the reason this is worth having. Every write in this app goes
 * through a Convex mutation called from a client component, and each of those
 * call sites catches its own failure and renders a message — `LogCallForm`,
 * `SubmitEvidenceForm`, `AuthorPanel`, the admin console, both opt-out pages.
 * That is the right behaviour for whoever is standing at the form, and it
 * means a submission that fails for everyone fails silently as far as anyone
 * operating the site is concerned. This is the half of the picture the server
 * cannot see.
 */

import * as Sentry from '@sentry/nextjs'
import {
  SENTRY_DENY_URLS,
  SENTRY_DSN,
  SENTRY_ENVIRONMENT,
  SENTRY_IGNORE_ERRORS,
  SENTRY_RELEASE,
  SENTRY_TRACES_SAMPLE_RATE,
} from './lib/observability'

Sentry.init({
  dsn: SENTRY_DSN,
  environment: SENTRY_ENVIRONMENT,
  release: SENTRY_RELEASE,
  tracesSampleRate: SENTRY_TRACES_SAMPLE_RATE,
  ignoreErrors: SENTRY_IGNORE_ERRORS,
  denyUrls: SENTRY_DENY_URLS,
  enableLogs: true,
  sampleRate: 1,

  /**
   * No session replay, and no `sendDefaultPii`.
   *
   * The quota argues for it — 50 replays a month is gone in an afternoon —
   * but the product argues for it more. This site publishes material about
   * named living people and tells them, in the rules, what it keeps. A
   * recording of a moderator's screen would contain unpublished drafts and
   * every suppressed case they scrolled past; a replay of an author's session
   * would contain them reading a case about themselves. Neither is something
   * this project should hold in a third party's storage in exchange for
   * slightly easier debugging.
   */
  sendDefaultPii: false,

  /**
   * A `ConvexError` is a decision, not a defect.
   *
   * The convention is set out in `convex/http.ts`: a gate that refuses
   * something on purpose throws `ConvexError({ code, message })` with a
   * sentence written for whoever hit it, while every other throw is a bug or
   * an outage. Reporting the first kind would fill the issue stream with
   * rate limits, expired opt-out links and posts that are too old to
   * submit — all of them the system working. The refusals still reach Sentry
   * where they are worth counting, but as logs from Convex, with a code
   * attached, rather than as errors here.
   */
  beforeSend(event, hint) {
    const error = hint?.originalException
    if (error instanceof Error && error.name === 'ConvexError') return null
    return event
  },
})

/**
 * App Router navigations. Without this export a client-side route change is
 * invisible to the SDK, so an error thrown after one is attributed to
 * whichever page happened to load first.
 */
export const onRouterTransitionStart = Sentry.captureRouterTransitionStart
