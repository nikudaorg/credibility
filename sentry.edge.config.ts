/**
 * Sentry for the edge runtime, which here means exactly one thing: the Clerk
 * middleware in `src/middleware.ts`, running on every request that is not a
 * static asset.
 *
 * It is a small surface and a load-bearing one. The middleware does not gate
 * anything — browsing is public and writes are enforced in Convex — so its
 * only way to fail is to fail entirely, and a middleware that throws takes
 * every route with it. That is worth a page.
 */

import * as Sentry from '@sentry/nextjs'
import {
  SENTRY_DSN,
  SENTRY_ENVIRONMENT,
  SENTRY_IGNORE_ERRORS,
  SENTRY_RELEASE,
  SENTRY_TRACES_SAMPLE_RATE,
} from './src/lib/observability'

Sentry.init({
  dsn: SENTRY_DSN,
  environment: SENTRY_ENVIRONMENT,
  release: SENTRY_RELEASE,
  tracesSampleRate: SENTRY_TRACES_SAMPLE_RATE,
  ignoreErrors: SENTRY_IGNORE_ERRORS,
  enableLogs: true,
  sampleRate: 1,
})
