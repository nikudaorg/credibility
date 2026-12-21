import type { MetadataRoute } from 'next'
import { SITE_URL } from '../lib/site'
import { SEARCH_INDEXING_ENABLED } from '../lib/indexing'

/**
 * Crawl policy, reflecting the rule that the archive may not be scraped or
 * copied in bulk (the rules, "Using this site"; the terms say the same).
 *
 * `SEARCH_INDEXING=off` disallows the whole site instead, for a deployment
 * that should stay dark. See src/lib/indexing.ts.
 *
 * The intent there is anti-bulk-scrape, not anti-discoverability — the
 * product wants a visitor to *find* a case. So ordinary search indexing of
 * the stable public pages is allowed, while the moderator surface and the
 * single-use opt-out token pages are disallowed for everyone, and known
 * AI-training / bulk crawlers are disallowed outright (they don't send
 * traffic back to the record and the "no bulk extraction" rule squarely
 * covers them).
 *
 * This is a defensible default; treat the exact crawler list as a
 * confirmable operational decision, not a settled policy.
 */
const AI_BULK_CRAWLERS = [
  'GPTBot',
  'OAI-SearchBot',
  'ChatGPT-User',
  'ClaudeBot',
  'Claude-Web',
  'anthropic-ai',
  'Google-Extended',
  'CCBot',
  'Bytespider',
  'PerplexityBot',
  'Amazonbot',
  'Meta-ExternalAgent',
  'Applebot-Extended',
]

/**
 * Note what this file deliberately does *not* do: it never disallows a case or
 * account path, not even when indexing is switched off.
 *
 * Disallowing a URL does not remove it from an index — it stops the crawler
 * fetching it, so the crawler never sees the 404 or the `noindex` that would
 * have retired it, and a URL-only listing can sit in the results indefinitely.
 * The two mechanisms have to be used the right way round: `noindex` and 404
 * empty the index, robots.txt only controls traffic. So `SEARCH_INDEXING=off`
 * leaves crawling allowed and blocks via the site-wide `noindex` in
 * app/layout.tsx, which is the configuration that actually clears out.
 *
 * The same reasoning is why a withdrawn case must answer 404 while staying
 * crawlable, rather than being hidden behind a disallow rule.
 *
 * `/admin`, `/opt-out/` and `/monitoring` are different: none of them was
 * ever meant to be in an index, so there is nothing to retire, and keeping
 * crawlers off a single-use token URL is the point. `/monitoring` is not a
 * page at all — it is where the browser posts its error reports, tunnelled
 * through this origin so content blockers cannot silently drop them
 * (next.config.ts) — and a crawler fetching it only wastes both sides' time.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      { userAgent: '*', allow: '/', disallow: ['/admin', '/opt-out/', '/monitoring'] },
      ...AI_BULK_CRAWLERS.map((userAgent) => ({ userAgent, disallow: '/' })),
    ],
    // Withheld while indexing is off: a sitemap is an invitation to index, and
    // the pages it lists are all answering `noindex`.
    ...(SEARCH_INDEXING_ENABLED ? { sitemap: `${SITE_URL}/sitemap.xml` } : {}),
    host: SITE_URL,
  }
}
