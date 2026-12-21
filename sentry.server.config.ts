/**
 * Sentry for the Next.js server runtime — server components, `generateMetadata`,
 * the sitemap, the OG image. Loaded by `src/instrumentation.ts`.
 *
 * What lands here is thinner than it looks. This app has no API routes and no
 * server actions: the server's whole job is rendering, and its reads go to
 * Convex. So the errors worth having are render failures and Convex being
 * unreachable — the case and account layouts deliberately swallow a failed
 * fetch rather than turn it into a 404, which is right for the reader and
 * invisible to everyone else until something reports it.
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
  // The free plan's binding constraint is errors, not logs: 5k events a month
  // against 5GB of structured logs, which at this volume is not a ceiling at
  // all. Enabling logs is what lets the case-activity feed be reported
  // without spending the allowance that real failures need.
  enableLogs: true,
  // Every error, no sampling. Five thousand a month is a generous ceiling for
  // a site this size, and a sampled error report is worse than none: it turns
  // "this happened twice" into a number nobody can reason about. Volume gets
  // controlled by dropping noise (`ignoreErrors`, inbound filters), never by
  // discarding a fraction of the real thing.
  sampleRate: 1,
})
