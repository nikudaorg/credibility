/**
 * What every Sentry entry point on the Next.js side agrees about.
 *
 * There are three of them — browser, Node server, edge middleware — and they
 * are separate files because the SDK loads them in separate runtimes, not
 * because they are meant to be configured differently. Anything that should
 * hold for all three lives here, so a setting cannot end up applied on the
 * server and forgotten in the browser.
 *
 * Note what this file does *not* cover: Convex. Almost everything worth being
 * told about — a case action, a submission, an opt-out, a model or X API
 * failure — happens in `convex/`, which runs in Convex's own runtime and
 * never loads this SDK. That half is `convex/lib/observe.ts` and
 * `convex/observability.ts`, and it reports to the same Sentry project.
 */

/**
 * Absent DSN means Sentry is off, and that is a supported state rather than a
 * broken one: `Sentry.init({ dsn: undefined })` is a no-op, so local
 * development and anyone's fresh clone run with no telemetry and no warnings.
 * Only the deployments that set the variable report.
 */
export const SENTRY_DSN = process.env.NEXT_PUBLIC_SENTRY_DSN

/**
 * Which deployment an event came from, so a preview build's noise never
 * reaches an alert armed for production.
 *
 * `VERCEL_ENV` is the authority when it exists ('production' | 'preview' |
 * 'development'). It is not `NEXT_PUBLIC_`, so it reads as undefined in the
 * browser bundle — hence the public mirror, which the build sets from the
 * same value. Falling back to 'development' is deliberate: an unlabelled
 * event is far more likely to be someone's laptop than production, and
 * guessing 'production' would put local noise into the alerts that matter.
 */
export const SENTRY_ENVIRONMENT =
  process.env.NEXT_PUBLIC_SENTRY_ENVIRONMENT ?? process.env.VERCEL_ENV ?? 'development'

/** Ties an event to the exact build, so a fixed bug stops being reported. */
export const SENTRY_RELEASE = process.env.NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA

/**
 * Tracing is off by default, and that is a quota decision rather than a
 * verdict on its usefulness.
 *
 * Spans are the easiest way to spend the free tier without noticing: every
 * page view and every server render emits one, so a single crawler pass
 * costs more than a month of the events this project actually wants. Errors
 * and the case-activity feed are the signal here; performance is not, yet.
 * Set the variable to a small fraction (`0.05`) if that changes.
 */
export const SENTRY_TRACES_SAMPLE_RATE = Number(process.env.NEXT_PUBLIC_SENTRY_TRACES_SAMPLE_RATE ?? '0')

/**
 * Noise that is never worth a notification, dropped before it is sent.
 *
 * Browser extensions, dead network requests and the two aborts every SPA
 * produces on navigation are the bulk of what an unfiltered frontend project
 * collects. None of them is a defect in this site, and each one costs an
 * event from a monthly allowance that the real signal has to fit inside.
 */
export const SENTRY_IGNORE_ERRORS = [
  // A navigation or a component unmount cancelling its own in-flight fetch.
  'AbortError',
  'The operation was aborted',
  'The user aborted a request',
  // Offline, captive portal, ad blocker, or the tab closing mid-request.
  'Failed to fetch',
  'NetworkError when attempting to fetch resource',
  'Load failed',
  // Benign, unactionable, and emitted by every browser that ships ResizeObserver.
  'ResizeObserver loop completed with undelivered notifications',
  'ResizeObserver loop limit exceeded',
  // Chrome extensions and injected scripts, reported against our origin.
  'Extension context invalidated',
  'chrome-extension://',
  'moz-extension://',
]

/**
 * Frames from anything that is not this site, dropped for the same reason.
 * A stack that only ever passes through an extension's bundle is that
 * extension's bug, and nobody here can act on it.
 */
export const SENTRY_DENY_URLS = [/^chrome-extension:\/\//i, /^moz-extension:\/\//i, /^safari-web-extension:\/\//i]
