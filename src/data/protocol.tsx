import Link from 'next/link';
import { ReactNode } from 'react';
// Shared with the backend, which stamps this on every case and history entry.
// See convex/lib/protocol.ts for why it is not written down twice.
import { CURRENT_PROTOCOL_VERSION } from '../../convex/lib/protocol';

export const CONTACT_ADDRESS = (
  <Link href="mailto:contact@example.com">contact@example.com</Link>
);

export interface ProtocolVersion {
  version: string;
  published: string;
  effective: string;
  changes: string;
  current?: boolean;
}

/**
 * Keep each entry to what changed for a reader — a sentence or two. The
 * reasoning belongs in the rules themselves, and the mechanics belong in the
 * code.
 */
export const protocolVersions: ProtocolVersion[] = [
  {
    version: CURRENT_PROTOCOL_VERSION,
    published: '2026-08-05',
    effective: '2026-08-05',
    changes: 'Initial public rules.',
    current: true
  }
];

export interface ProtocolSection {
  number: number;
  name: string;
  body: ReactNode[];
}

/**
 * The rules, in full. There is no longer or more official version elsewhere.
 *
 * Write for the person a case is about. Say what happens and what it means
 * for them; leave out how it is built. Which models run in what order, what
 * shape their answers take, which of them can search — none of that changes
 * what anyone can expect from us, and it is published per case anyway, at the
 * address §8 points to.
 *
 * This page is not where we bind ourselves in general. It binds us in the
 * things that matter to the person reading it — what we will and will not
 * publish about them, and what they can do about it. Our internal
 * safeguards belong in the spec, which is the more useful place for them
 * anyway: it can say how they work. A rule here that a reader cannot act on
 * is a rule in the wrong document, and one whose promise is not true on
 * every path is worse than no rule at all.
 */
export const protocolSections: ProtocolSection[] = [
  {
    number: 1,
    name: 'What this is',
    body: [
      'Log this call records public statements about the future. Each case holds one statement: what was said, what we take it to claim, the criteria it will be judged against, and in time whether those criteria were met.'
    ]
  },
  {
    number: 2,
    name: 'What this is not',
    body: [
      'We do not score, rank, or profile anyone, and we do not say who is reliable. A case is about one statement and nothing else.',
      'We turn down statements about private individuals or minors; anyone’s personal life, health, or family; accusations of crime or misconduct dressed up as predictions; anything that rests on sarcasm, an image, or a long thread rather than on the words; anything that would need us to judge someone’s motives or sincerity; and anything with no public source that could settle it.',
      'A case we should not have opened comes down.'
    ]
  },
  {
    number: 3,
    name: 'Logging a statement',
    body: [
      'A case is opened only when someone asks for it — by tagging our bot under a public post on X, or by pasting a link into the form here while signed in. We do not crawl accounts, build histories, or collect posts in bulk. We look only at posts we are pointed to.',
      'The post must be less than a week old. The record exists to hold a claim from before it could be judged; an older post arrives already judged.',
      'Asking for a case gives no ownership of it, and no right to have it changed or removed later.'
    ]
  },
  {
    number: 4,
    name: 'What counts as a recordable prediction',
    body: [
      'A reading is drafted for review: the narrowest claim the words will bear, a deadline, and the criteria that will settle it. Several models do this independently. Nothing drafted is published as it stands — see §8.',
      'A reading may say how firmly the statement was worded: hedged, qualified, plain, or emphatic. That rests only on the words used — "might", "probably", "will", "mark my words". It is not a claim about what the author believed or knew, and it is never added up into a score.'
    ]
  },
  {
    number: 5,
    name: 'Context and the time boundary',
    body: [
      'We read the conversation around a post.',
      'What was claimed is settled by the post together with what its author said about it publicly in the week that followed. Inside that week a later post can supply what the first one left open, and can equally narrow it, correct it, or take it back; a reading we have already drafted, or published, is drafted again to match. A reading already on the case stays there until a person approves its replacement (§8), and is then kept on the page, marked as superseded.',
      'After that week the record is closed. Nothing said later reopens it by itself — not an added detail, not a contradiction. The account a case names can still reject the reading or publish a comment, at any time and with no deadline (§9), and anyone can ask us to look at a case again.'
    ]
  },
  {
    number: 6,
    name: 'Filling the gaps',
    body: [
      'Almost nothing said in public is fully specified: a timeframe, a source, or a threshold is left for the reader to supply. Reading only what is literally stated would make nearly everything uncheckable, so we fill the gaps the way an ordinary reader plausibly would — and where the author has already filled them in themselves, we use their terms and cite the post they came from.',
      'Deadlines leave room for the resolving figure to actually be published.'
    ]
  },
  {
    number: 7,
    name: 'Vague wording',
    body: [
      'A vague word — "crash", "surge" — takes the threshold ordinary usage gives it, where there is one. Where there is not, the criteria say what would clearly meet the claim and what would clearly miss it, and an outcome between the two is recorded as inconclusive. The vaguer the wording, the wider that band.',
      'Where nothing can fix what a claim is even about, there is no recordable prediction. That is a real outcome, recorded with its reasons.'
    ]
  },
  {
    number: 8,
    name: 'Review before publication',
    body: [
      'A person reads every draft, may change it, and publishes what they approve. The case then shows what review changed: what it added is marked in the text, and where it cut is marked without reprinting the cut words. Those words are a model’s unapproved reading of someone’s statement, and they do not belong on a public page about that case.',
      'Each case also links the exact instructions the models were given, with everything case-specific left as a named blank. You can check the method without us republishing the models’ raw answers, unreviewed submissions, or the text of anyone’s posts.'
    ]
  },
  {
    number: 9,
    name: 'The author’s rights',
    body: [
      'At any time — there is no window and no deadline — the account a case names can confirm the reading, reject it, or publish a comment. All three appear on the case page.',
      'That response can be changed later, and every version stays in the case history.',
      'None of them changes the case by itself. A rejection records disagreement; it is not a deletion request. A comment is published as the author’s own words, not adopted as ours. An author can change their position later, and the earlier one stays in the history.',
      <>
        If you wish to request the case edit or takedown, email us at{' '}
        {CONTACT_ADDRESS}
      </>,
      <>
        Anyone can ask us to look at a case again, or to correct or remove it,
        at the same address. We aim to answer within one business day, and no
        re-review is automatic. The <Link href="/terms">terms</Link> and{' '}
        <Link href="/privacy">privacy</Link> pages say what we weigh.
      </>
    ]
  },
  {
    number: 10,
    name: 'How a case resolves',
    body: [
      'A published case is looked at again on one of two triggers: someone submits evidence, or the case reaches its review date. Anyone signed in can submit evidence.',
      'The research is done afresh, and part of it is deliberately kept away from whatever was submitted, so that at least one assessment cannot be steered by it.',
      'Nothing resolves automatically. A person decides: criteria met, criteria not met, inconclusive, a later review date, or leaving the case open. Where that decision differs from what the research proposed, the case says so. Sources the research turned up are published with the decision.',
      'An outcome is never quietly replaced. Where a later review changes it, the earlier one stays on the page, marked as superseded, next to what replaced it.'
    ]
  },
  {
    number: 11,
    name: 'Using this site',
    body: [
      <>
        Read it, link to it, quote it. Do not scrape it, and do not copy the
        archive in bulk. Cases may not be used for decisions about employment,
        credit, insurance, housing, education, immigration, licensing, policing,
        security clearance, or access to essential services. The{' '}
        <Link href="/terms">terms</Link> say the same.
      </>
    ]
  },
  {
    number: 12,
    name: 'Changes to these rules',
    body: [
      'These rules are versioned. Changes are published as new versions at this address, never as silent edits. Every case records which version each step happened under.'
    ]
  }
];

export const CURRENT_PROTOCOL = protocolVersions.find((v) => v.current)!;
