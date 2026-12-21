'use client'

/**
 * The last resort: a failure in the root layout itself, which is the one place
 * `error.tsx` cannot catch because `error.tsx` renders inside it.
 *
 * It replaces the whole document, so it has to supply its own `<html>` and
 * `<body>` and import its own styles — none of `src/app/layout.tsx` has run.
 * Only the tokens and the base sheet are pulled in: this page has no header,
 * no footer and no case content, and loading the rest to render four elements
 * would be weight on the one route least able to afford a slow first paint.
 *
 * If this ever renders, the site is broken rather than a page is, which is why
 * the copy is plainer than the error page's and offers the home page instead
 * of a route that might be equally broken.
 */

import { useEffect } from 'react'
import * as Sentry from '@sentry/nextjs'
import '../styles/tokens.css'
import '../styles/base.css'
import '../styles/layout.css'
import '../styles/pages.css'

export default function GlobalError({ error }: { error: Error & { digest?: string } }) {
  useEffect(() => {
    Sentry.captureException(error)
  }, [error])

  return (
    <html lang="en">
      <body>
        <div className="container">
          <div className="not-found">
            <p className="not-found__id">Error</p>
            <h1>The site failed to load</h1>
            <p className="u-small not-found__detail">
              This is a fault in the site, not in the archive. Reloading may be enough; if it isn’t, the problem
              has already been reported.
            </p>
            <a href="/" className="btn btn--secondary">
              Return to the home page
            </a>
          </div>
        </div>
      </body>
    </html>
  )
}
