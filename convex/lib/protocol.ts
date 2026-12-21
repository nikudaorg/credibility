/**
 * The version of the published rules, and the only place it is written down.
 *
 * Two halves of the app need it and used to hold it separately: the backend
 * stamps it on every case and every history entry, and the rules page lists
 * the versions a reader can look up. They drifted — the page was reset to
 * v1.0 at release while the backend went on stamping v1.8, so a case page
 * cited a version of the rules that had never been published, linking to a
 * page that did not list it. Neither half could see the other was wrong.
 *
 * So it lives here, in a file with no imports, which both halves can read:
 * `src/data/protocol.tsx` for the entry it presents as current, and
 * `lib/cases.ts` for what gets stamped. Bumping it means adding the matching
 * entry to that list — a version stamped on a case a reader cannot then look
 * up is the failure this file exists to prevent.
 */
export const CURRENT_PROTOCOL_VERSION = 'v1.0'
