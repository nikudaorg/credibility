/**
 * Next.js's server-side instrumentation hook. It runs once per runtime, before
 * any request is handled, which is the only moment early enough for an error
 * reporter to see the first error rather than the second.
 *
 * The dynamic imports are not stylistic. Loading both configs unconditionally
 * would pull the Node build of the SDK into the edge bundle, where several of
 * its dependencies do not exist — so each runtime imports only its own.
 */

import * as Sentry from '@sentry/nextjs'

export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    await import('../sentry.server.config')
  }
  if (process.env.NEXT_RUNTIME === 'edge') {
    await import('../sentry.edge.config')
  }
}

/**
 * Errors thrown while rendering a request, handed over by Next.js with the
 * routing context attached — which route, which render phase, whether it was
 * a server component or the router. Without this export those errors still
 * reach the console, but arrive in Sentry stripped of everything that would
 * say where they happened.
 */
export const onRequestError = Sentry.captureRequestError
