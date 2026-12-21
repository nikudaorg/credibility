/**
 * The site's public origin, used for canonical links, OG tags, robots and
 * the sitemap.
 *
 * Resolution order matters. `VERCEL_URL` is only consulted on *preview*
 * deployments: on a production deployment it holds the generated
 * `*.vercel.app` hostname rather than the custom domain, so preferring it
 * there would silently point every canonical URL away from the real site.
 *
 * Server-only by design — `VERCEL_ENV`/`VERCEL_URL` are not `NEXT_PUBLIC_`
 * and so read as undefined in a client bundle. Every current consumer
 * (layout metadata, sitemap, robots) renders on the server. If a client
 * component ever needs this, set `NEXT_PUBLIC_SITE_URL` so both sides agree
 * and avoid a hydration mismatch.
 */
function resolveSiteUrl(): string {
  const explicit = process.env.NEXT_PUBLIC_SITE_URL
  if (explicit) return explicit.replace(/\/+$/, '')
  if (process.env.VERCEL_ENV === 'preview' && process.env.VERCEL_URL) {
    return `https://${process.env.VERCEL_URL}`
  }
  return 'https://logthiscall.com'
}

export const SITE_URL = resolveSiteUrl()
