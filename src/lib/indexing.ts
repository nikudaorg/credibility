import type { Metadata } from 'next'

/**
 * Escape hatch for keeping a whole deployment out of the search engines.
 *
 * On unless `SEARCH_INDEXING` is explicitly `off`. The site is meant to be
 * found — a case nobody can reach is a case nobody can check — so this exists
 * for the odd environment that should stay dark, not as a normal state.
 */
export const SEARCH_INDEXING_ENABLED = process.env.SEARCH_INDEXING !== 'off'

/**
 * `follow` stays true. The point is to keep *this* page out of the results,
 * not to strand the crawler — links out of it lead to pages that may well be
 * indexable, and a dead end teaches the crawler nothing.
 */
export const NOINDEX: Metadata['robots'] = { index: false, follow: true }

/**
 * Whether a case page may be indexed, given the state the public record is in.
 *
 * The rule is that a reading nobody has approved is never findable by
 * searching the name it belongs to. `awaiting-review` is exactly that state —
 * `cases.toPublic` withholds every substantive field while a case sits in it,
 * so the page carries a source link and nothing anyone reviewed. A closed case
 * stays `awaiting-review` for the same reason, and so falls under the same
 * rule without needing its own clause.
 *
 * Everything published is indexable, including `unconfirmed` and `disputed`.
 * That is deliberate and it is the whole point: a case the author has not
 * answered is the ordinary state of the record, and a case they dispute
 * carries their dispute on the page. The alternative to this page ranking is
 * not silence — the post it is about is already public and already indexed,
 * along with whatever anyone else said about it. This is the only page that
 * carries the author's side, so hiding it helps them least.
 *
 * `null` covers a case that does not exist, is suppressed, or is held back
 * pending an attribution check: `cases.get` returns nothing for all three, and
 * none of them should be in an index.
 */
export function caseIsIndexable(
  record: { confirmation?: string } | null | undefined,
): boolean {
  if (!SEARCH_INDEXING_ENABLED) return false
  if (!record) return false
  return record.confirmation !== 'awaiting-review'
}

/** `robots` metadata for a case page, or undefined to inherit the default. */
export function caseRobots(
  record: { confirmation?: string } | null | undefined,
): Metadata['robots'] | undefined {
  return caseIsIndexable(record) ? undefined : NOINDEX
}

/**
 * `robots` metadata for an account page.
 *
 * This is the page the case rule most has to hold on, because it is the one
 * addressed by a person's name rather than by a case identifier. An account
 * whose every case is still under review would otherwise be indexable while
 * each of its cases is not — the name findable, the reason for it not — so the
 * page follows the cases: indexable only once at least one of them is.
 *
 * An account with nothing published stays out until something is, and comes in
 * on the next crawl afterwards.
 */
export function accountRobots(
  records: Array<{ confirmation?: string }> | null | undefined,
): Metadata['robots'] | undefined {
  return records?.some((record) => caseIsIndexable(record)) ? undefined : NOINDEX
}
