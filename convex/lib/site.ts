/**
 * Where a human is sent, as opposed to where a machine is sent.
 *
 * Its own module rather than a constant in `lib/cases.ts`, because a case's
 * history now reports itself (`lib/observe.ts`) and every notification wants a
 * link to the case it is about. Leaving this where it was would have made the
 * record-keeping depend on the reporting and the reporting depend on the
 * record-keeping — a cycle, to share one string.
 *
 * The frontend has its own copy of this decision in `src/lib/site.ts`, and
 * necessarily so: that one resolves Vercel's per-deployment URLs at build
 * time, while this one runs on a Convex deployment that knows nothing about
 * Vercel. They agree on the default and are set independently.
 */

/**
 * The public frontend origin — what case links and opt-out links in bot
 * replies, moderator tooling and Sentry notifications point at. Set the
 * SITE_URL env var on a non-production Convex deployment so its links resolve
 * to that deployment's own frontend instead of production's.
 *
 * Not to be confused with CONVEX_SITE_URL, which Convex supplies itself and
 * which addresses this deployment's HTTP actions (see xBotActions.ts).
 */
export const SITE_URL = (process.env.SITE_URL ?? 'https://logthiscall.com').replace(/\/+$/, '')

/** The one way a case's public address is spelled. */
export function caseUrl(caseId: string): string {
  return `${SITE_URL}/cases/${caseId}`
}
