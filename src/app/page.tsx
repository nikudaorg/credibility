'use client'

import Link from 'next/link'
import { useQuery } from 'convex/react'
import { api } from '../../convex/_generated/api'
import { CaseRegister } from '../components/CaseRegister'
import { EmptyState } from '../components/EmptyState'
import { LoadingRecord } from '../components/LoadingRecord'
import { SpecimenLabel } from '../components/SpecimenLabel'

const PROCEDURE = [
  {
    title: 'Someone logs a call',
    detail:
      'See a public post that says something about the future? Tag the bot under it, or paste a link into the form. We check who actually wrote the post before the case appears.'
  },
  {
    title: 'Models draft a reading',
    detail:
      'Posts rarely state a clean prediction. From what is there, we infer the reading an ordinary reader could have taken at the time — never a claim about what the author privately meant. The instructions the models were given are published with every case.'
  },
  {
    title: 'A person reviews it',
    detail:
      'A reviewer reads the post, its context, and the draft, then decides what is published. The case shows what they changed, marked word by word — or records that they changed nothing.'
  },
  {
    title: 'The author gets their say',
    detail: (
      <>
        The account named can confirm the reading, reject it, or publish a
        comment, at any time. That response can be changed later, and every
        version stays in the case history. Rejecting does not take the case
        down — to ask for that, write to{' '}
        <Link href="mailto:contact@example.com">contact@example.com</Link>.
      </>
    )
  },
  {
    title: 'The record resolves against fixed criteria',
    detail:
      'Anyone can submit evidence at any time, and a review opens by itself when the case’s review date arrives. Either way a person decides: criteria met, criteria not met, or inconclusive.'
  }
];

export default function HomePage() {
  const cases = useQuery(api.cases.list)
  if (cases === undefined) return <LoadingRecord />

  // The caption calls this "a published case record", so it has to be one.
  // Falling through to the newest case of any kind used to put a case still
  // under review under that caption, with an empty status row.
  const published = cases.filter((c) => c.publishedAt)
  const specimen = published.find((c) => c.resolution && c.resolution !== 'unresolved') ?? published[0]
  const recent = published.slice(0, 4)

  return (
    <div className="container">
      <section className="hero">
        <div>
          <h1>What was predicted. What happened.</h1>
          <p className="hero__lede">
            An independent archive of what public figures said about the future.
            Each case records one statement, the reading an ordinary reader
            could take from it, and the criteria that will settle it — fixed
            before anyone knows the answer.
          </p>
          <div className="hero__actions">
            <Link href="/cases" className="btn">
              Browse the cases
            </Link>
            <a href="#procedure" className="hero__secondary">
              How it works
            </a>
          </div>
        </div>
        {specimen && <SpecimenLabel record={specimen} />}
      </section>

      <section className="section" aria-labelledby="recent-heading">
        <div className="section__heading">
          <h2 id="recent-heading">Recently published</h2>
          <Link href="/cases" className="section__aside">
            All cases →
          </Link>
        </div>
        {recent.length > 0 ? (
          <CaseRegister cases={recent} />
        ) : (
          <EmptyState title="Nothing published yet" />
        )}
      </section>

      <section
        className="section"
        id="procedure"
        aria-labelledby="procedure-heading"
      >
        <div className="section__heading">
          <h2 id="procedure-heading">How a statement becomes a record</h2>
          <Link href="/protocol" className="section__aside">
            The full rules →
          </Link>
        </div>
        <ol className="procedure">
          {PROCEDURE.map((step) => (
            <li className="procedure__step" key={step.title}>
              <h3 className="procedure__title">{step.title}</h3>
              <p className="procedure__detail">{step.detail}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="section" aria-labelledby="tenets-heading">
        <div className="section__heading">
          <h2 id="tenets-heading">What this record is not</h2>
        </div>
        <div className="tenets">
          <div className="tenets__item">
            <h3 className="tenets__title">Not a score</h3>
            <p>
              The record covers one statement at a time. No rankings, no
              percentages, no conclusions about anyone in general.
            </p>
          </div>
          <div className="tenets__item">
            <h3 className="tenets__title">Not automated judgment</h3>
            <p>
              Models draft, but nothing is published and no case resolves
              without a person approving it. What every case shows is what the
              reviewer changed — marked word by word, or recorded as unchanged
              — and the instructions the models were given.
            </p>
          </div>
          <div className="tenets__item">
            <h3 className="tenets__title">Not a verdict on a person</h3>
            <p>
              A case says whether one statement met criteria published in
              advance — nothing more, and never a finding about anyone’s
              honesty or reliability. Authors can confirm, dispute, comment, or
              opt out, and those rights are part of the rules.
            </p>
          </div>
        </div>
      </section>

      <section className="section aside-note" aria-labelledby="markets-heading">
        <h2 id="markets-heading" className="aside-note__title">
          How is that different from prediction markets?
        </h2>
        <p className="aside-note__body">
          A market prices a question for people who chose to bet. This keeps an
          archive of predictions made online, whether the author is willing to
          bet or not.
        </p>
      </section>
    </div>
  );
}
