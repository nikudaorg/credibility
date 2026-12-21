import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { cache } from 'react';
import { notFound } from 'next/navigation';
import { fetchQuery } from 'convex/nextjs';
import { api } from '../../../../convex/_generated/api';
import { caseRobots } from '../../../lib/indexing';

/**
 * Three outcomes, and the middle one is the reason this is not a boolean.
 *
 *   a record — the case exists and is public
 *   `null`   — it does not: no such id, suppressed, or held pending an
 *              attribution check. `cases.get` collapses all three, which is
 *              what we want; none of them is a page.
 *   `undefined` — we could not ask. The backend is down or slow.
 *
 * A failed fetch must never be treated as `null`. A 404 is how this site tells
 * search engines a case is gone, so answering 404 during an outage would ask
 * them to drop the entire archive over a bad minute, and getting back in costs
 * a recrawl per case. An outage renders the page and lets the client retry.
 *
 * `cache` scopes to one request, so `generateMetadata` and the layout body
 * share a single query rather than issuing two.
 */
const loadCase = cache(async (caseId: string) => {
  try {
    return await fetchQuery(api.cases.get, { caseId });
  } catch {
    return undefined;
  }
});

/**
 * The crawl rule for everything about one case — the case itself, its stages,
 * and the procedure appendix — decided once, because they are one record and
 * cannot differ in how findable they are.
 *
 * It lives on the layout rather than on each page because the pages below set
 * titles but not `robots`, and because the procedure route is a client
 * component that cannot export metadata at all.
 *
 * The state has to be read on the server either way. The record itself loads
 * in the browser, and a `noindex` injected after hydration asks a crawler to
 * render the page and then change its mind — not a thread to hang this on.
 */
export async function generateMetadata({
  params
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  return { robots: caseRobots(await loadCase(id)) };
}

/**
 * A withdrawn case has to answer 404, not render a not-found *view* with a 200.
 * The difference is invisible to a reader and decisive to a crawler: a 200
 * carrying an apology is a soft 404, which search engines treat inconsistently
 * and may keep indexed indefinitely. A real 404 is what actually retires the
 * URL — and it is the only part of removal that works without asking anyone.
 *
 * `notFound()` renders the same NotFoundView as before, via app/not-found.tsx.
 */
export default async function CaseLayout({
  children,
  params
}: {
  children: ReactNode;
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  if ((await loadCase(id)) === null) notFound();
  return children;
}
