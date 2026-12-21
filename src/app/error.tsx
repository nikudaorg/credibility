'use client'

/**
 * What a reader sees when a page fails to render, and the only place a render
 * failure gets reported from.
 *
 * Next.js catches these before they reach the browser's error handler, so
 * without an explicit `captureException` here they are visible in a Vercel
 * function log and nowhere else. `onRequestError` in `src/instrumentation.ts`
 * covers the server's side of the same failure; this covers the client's, and
 * a hydration error only ever exists on this side.
 *
 * The wording follows the 404's: say what happened, do not apologise at
 * length, and offer the register rather than a dead end. A reader who arrived
 * from a link in a case has no use for a stack trace and should not be shown
 * the shape of one.
 */

import { useEffect } from 'react'
import Link from 'next/link'
import * as Sentry from '@sentry/nextjs'

export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    Sentry.captureException(error)
  }, [error])

  return (
    <div className="container">
      <div className="not-found">
        <p className="not-found__id">Error</p>
        <h1>This page could not be shown</h1>
        <p className="u-small not-found__detail">
          Something failed while building the page. The record itself is unaffected — nothing here changes what
          the archive holds.
        </p>
        <div className="not-found__actions">
          <button type="button" className="btn btn--secondary" onClick={reset}>
            Try again
          </button>
          <Link href="/cases" className="btn btn--secondary">
            Browse the case register
          </Link>
        </div>
      </div>
    </div>
  )
}
