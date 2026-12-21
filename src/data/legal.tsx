import type { ReactNode } from 'react';
import { CONTACT_ADDRESS } from './protocol';

/**
 * These pages deliberately do not name an operator, give a postal address, or
 * pick a governing law. That is a decision, not an oversight.
 *
 * A placeholder would have been worse than the omission. `[operator name]`
 * shipped to production reads as a site that forgot; saying plainly that there
 * is no company yet reads as a site that decided. The second is true.
 *
 * What to add when that changes: name and address in "Who runs this" and "Who
 * is responsible", a governing-law sentence in "Changes", and the supervisory
 * authority named in "Your rights". They go in together — the address is what
 * a complaint, a correction, and a data-protection request are all sent to.
 */

export interface LegalSection {
  name: string;
  body: ReactNode[];
}

export const termsUpdated = '2026-08-05';

export const termsSections: LegalSection[] = [
  {
    name: 'Who runs this',
    body: [
      <>
        Log this call is run by{' '}
        the deployment operator,
        independently, with no company behind it and no funding.
      </>,
      <>
        This is just a personal effort to improve epistemic standards on X, with
        no intention of putting anyone on trial. Talk to me if you are
        uncomfortable with anything on the website.
      </>,
      <>
        Write to {CONTACT_ADDRESS} about anything on the site. Every message is
        read, and answered.
      </>
    ]
  },
  {
    name: 'What a case is',
    body: [
      'A case is a narrow finding about one statement, against criteria published before the outcome was known. It is not a judgment about anyone’s honesty, reliability, character, or intent, and it says nothing about a person beyond the statement it names.',
      'Our readings are inferences and can be wrong. Tell us when one is.'
    ]
  },
  {
    name: 'Using the site',
    body: [
      'Read it, link to it, quote it. Do not scrape it, and do not copy the archive in bulk or republish it as a dataset.',
      'Cases may not be used to make decisions about people — employment, credit, insurance, housing, education, immigration, licensing, policing, security clearance, or access to essential services.',
      'You may not use the site to harass anyone, or to submit statements you know to be wrongly attributed. Asking us to record a statement gives you no ownership of the resulting case and no right to have it changed or removed; we can decline or remove any case at our discretion.'
    ]
  },
  {
    name: 'If something here is wrong',
    body: [
      <>
        Write to {CONTACT_ADDRESS}. Tell us which case and what is wrong with
        it, and we will look at it and tell you what we decided.
      </>,
      'Correction and removal requests are decided on their merits. We are not promising an outcome in advance in either direction — neither that a case comes down because someone objects, nor that it stays up because we published it.'
    ]
  },
  {
    name: 'Liability',
    body: [
      'The site is provided as it is. We are not liable for anything you do on the basis of a case, and we do not promise the site will be available or free of errors. Nothing here limits liability that cannot be limited by law.'
    ]
  },
  {
    name: 'Changes',
    body: [
      'We may change these terms; the date above says when they last changed. The rules are versioned separately.'
    ]
  }
];

export const privacyUpdated = '2026-08-05';

export const privacySections: LegalSection[] = [
  {
    name: 'What we hold',
    body: [
      'About the person a case names: their public X account name, a link to the public post, the date, our reading of it, and what happened to the case afterwards. To read a post in context we also store the text of that post and of the posts immediately around it — the ones it replies to, quotes, or reposts — which can include posts written by other people.',
      'About people who sign in: the X handle, display name, and account identifier that X passes to us through our sign-in provider. We do not ask for anything else, and we do not use tracking or advertising cookies.',
      'We read posts only to understand a specific one someone has pointed us to. We do not crawl accounts or collect data in bulk.'
    ]
  },
  {
    name: 'Why we may hold it',
    body: [
      'We publish material about named people in the public interest: keeping a checkable record of public statements about the future is journalism and research, and it cannot be done without naming who said what. That is our legitimate interest, and we weigh it against the interests of the person named every time — which is why cases are narrow, criteria are fixed in advance, and nothing is published before a person reviews it.',
      'For people who sign in, we hold account data because it is what lets us know who is asking and confirm that an author is who they say they are.'
    ]
  },
  {
    name: 'Who else sees it',
    body: [
      'Our sign-in provider (Clerk) and our database and hosting providers (Convex, Vercel) process data on our behalf. We read posts through X’s API, and we send the text of a source post and the posts around it to AI providers to draft a reading of it. Nobody buys data from us and we run no advertising.'
    ]
  },
  {
    name: 'How long',
    body: [
      'Cases are kept indefinitely — a record that disappears is not a record. When a case comes off the public site it is hidden rather than deleted. Contact us to request deletion.'
    ]
  }
];
