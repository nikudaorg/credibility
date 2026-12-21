'use client'

import { InfoTip } from './InfoTip'
import type { DiffSegment } from '../data/types'
import { Scissors } from './Scissors';

/**
 * What editorial review did to the models' draft, shown as the change itself.
 *
 * The diff is one-sided, and that is the whole shape of it. Text review added
 * is marked where it stands, because it is the moderator's own writing and is
 * already published. Text review removed is not shown at all — it is
 * unreviewed model prose about a named person, and the review gate exists
 * precisely to keep that off a public page — so each removal is a mark saying
 * a cut happened here, with no content, no length, and no count behind it.
 *
 * Shown in place rather than beside: the reader is looking at the published
 * interpretation, and the question the toggle answers is "how much of this is
 * ours" — which is a question about these words, in this paragraph, not about
 * a second copy of them further down.
 */

export function DiffText({ segments }: { segments: DiffSegment[] }) {
  return (
    <>
      {segments.map((segment, index) =>
        segment.kind === 'cut' ? (
          <span
            className="diff__cut"
            key={index}
            title="Text the models drafted and review removed"
          >
            <span aria-hidden="true">
              <Scissors />
            </span>
            <span className="u-visually-hidden">
              [text the models drafted here was removed by review, and is not
              published]
            </span>
          </span>
        ) : segment.kind === 'added' ? (
          <ins className="diff__added" key={index}>
            {segment.text}
          </ins>
        ) : (
          <span key={index}>{segment.text}</span>
        )
      )}
    </>
  );
}

/** A criterion the reviewer dropped: the list's own deletion, marked the same way. */
export function DiffDropped() {
  return (
    <li className="diff__dropped">
      <span className="diff__cut">
        <span aria-hidden="true">
          <Scissors />
        </span>
      </span>{' '}
      A criterion the models drafted was removed by review.
    </li>
  );
}

/**
 * The two fields that are not prose: a date and a four-value classification.
 *
 * Both sides are shown here, where the prose only ever shows one. The
 * difference is not an inconsistency — what the review gate protects against
 * is an unreviewed *reading of what someone said* reaching a public page, and
 * a date is not a reading. Naming the one the models proposed next to the one
 * a person substituted describes our procedure rather than the author.
 */
export function ValueChange({ from, to }: { from: string; to: string }) {
  return (
    <span className="value-change">
      <del className="value-change__from">{from}</del>
      <span className="value-change__arrow" aria-hidden="true">
        <span className="value-change__label">changed to</span>
      </span>
      <span className="u-visually-hidden">changed to</span>
      <ins className="value-change__to">{to}</ins>
    </span>
  );
}

export function DiffLegend() {
  return (
    <p className="diff-legend">
      <span className="diff-legend__item">
        <ins className="diff__added">Green</ins> — added by review
      </span>
      <span className="diff-legend__item">
        <span className="diff__cut" aria-hidden="true">
          <Scissors />
        </span>{' '}
        Text removed
        <InfoTip label="Why the removed text is not shown">
          We publish where human review cut something from the LLMs' draft, not
          what it cut.
        </InfoTip>
      </span>
    </p>
  );
}
