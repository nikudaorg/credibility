import type { MetadataRoute } from 'next'
import { SITE_URL } from '../lib/site'

/**
 * The stable public pages only. Individual case and account pages are
 * intentionally omitted: they are data-driven, and the rules prohibit bulk
 * extraction of the record — a sitemap enumerating every case would be
 * exactly the crawl surface that rule exists to discourage. Search engines
 * still reach individual cases through in-page links.
 */
export default function sitemap(): MetadataRoute.Sitemap {
  const paths = ['', '/cases', '/protocol', '/submit', '/bot-opt-out', '/terms', '/privacy']
  return paths.map((path) => ({
    url: `${SITE_URL}${path}`,
    changeFrequency: path === '/cases' ? 'daily' : 'monthly',
    priority: path === '' ? 1 : 0.7,
  }))
}
