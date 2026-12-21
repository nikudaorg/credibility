import type { Metadata } from 'next'
import type { ReactNode } from 'react'
import { ClerkProvider } from '@clerk/nextjs'
import { Public_Sans, Source_Serif_4 } from 'next/font/google'
import { SiteFooter } from '../components/SiteFooter'
import { SiteHeader } from '../components/SiteHeader'
import { SITE_URL } from '../lib/site'
import { NOINDEX, SEARCH_INDEXING_ENABLED } from '../lib/indexing'
import { ConvexClientProvider } from './providers'
import '../styles/tokens.css'
import '../styles/base.css'
import '../styles/layout.css'
import '../styles/components.css'
import '../styles/pages.css'

const serif = Source_Serif_4({
  subsets: ['latin'],
  variable: '--font-serif',
  display: 'swap',
})

const sans = Public_Sans({
  subsets: ['latin'],
  variable: '--font-sans',
  display: 'swap',
})

const DESCRIPTION =
  'Log this call keeps an independent public archive of what public figures said about the future: each case infers the reading a reasonable reader could take from the post, under a disclosed protocol, and resolved against criteria fixed in advance.';

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  // Site-wide `noindex` when indexing is switched off, inherited by every page
  // that does not set its own. This, not robots.txt, is what actually empties
  // an index — see src/app/robots.ts.
  ...(SEARCH_INDEXING_ENABLED ? {} : { robots: NOINDEX }),
  title: {
    default: 'Log this call — an independent archive of checkable predictions',
    template: '%s — Log this call',
  },
  description: DESCRIPTION,
  applicationName: 'Log this call',
  openGraph: {
    type: 'website',
    siteName: 'Log this call',
    url: SITE_URL,
    title: 'Log this call — an independent archive of checkable predictions',
    description: DESCRIPTION,
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Log this call — an independent archive of checkable predictions',
    description: DESCRIPTION,
  },
}

const themeScript = `(function () {
  try {
    var q = new URLSearchParams(location.search).get('theme')
    var t = q || localStorage.getItem('theme')
    if (t === 'light' || t === 'dark') {
      document.documentElement.dataset.theme = t
    }
  } catch (e) {}
})()`

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className={`${serif.variable} ${sans.variable}`}>
        <ClerkProvider>
          <ConvexClientProvider>
            <a href="#main" className="skip-link">
              Skip to content
            </a>
            <div className="shell">
              <SiteHeader />
              <main id="main" className="shell__main">
                {children}
              </main>
              <SiteFooter />
            </div>
          </ConvexClientProvider>
        </ClerkProvider>
      </body>
    </html>
  )
}
