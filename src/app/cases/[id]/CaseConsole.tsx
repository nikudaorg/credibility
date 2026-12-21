'use client';

/*
 * THESIS: The case as a reading-room console, not an article — a framed
 * instrument whose bays hold the reading and the disposition, with a live
 * history strip along the bottom. Refuses both the scrolling case-document and
 * the tab bar: everything deeper is a real place you travel to.
 * OWN-WORLD: The museum wall label (pinned) run as instrumentation: hairline
 * gutters instead of cards, mono readouts and counts, small-caps bay labels,
 * one amber seal for certification, 2px corners, near-silent motion.
 * STORY: A visitor reads the statement, the reading taken from it, and how it
 * settled, all at rest. Every deeper layer is entered from the thing it
 * explains — criteria from the reading, sources from the verdict, the case
 * history from the strip — and each is a routed destination with its own
 * instrument.
 * FIRST VIEWPORT: framed console — identity band, serif title, source line;
 * two bays (the reading left, the disposition right) divided by a hairline;
 * the history strip across the foot. No stage open, nothing scrolling.
 * FORM: The accession ledger, rebuilt as a console — seed 9e1fa3d3, own-list
 * candidate 6. Staging re-committed after review: routed stages
 * (/cases/[id]/<stage>), console compacts to a head band when one is open,
 * and each stage is authored as its own instrument rather than a pane.
 */

import Link from 'next/link';
import { useParams } from 'next/navigation';
import type { ReactNode } from 'react';
import { useQuery } from 'convex/react';
import { api } from '../../../../convex/_generated/api';
import { AuthorInvite } from '../../../components/AuthorInvite';
import { AuthorPanel } from '../../../components/AuthorPanel';
import { ConfirmationTag } from '../../../components/ConfirmationTag';
import { HistoryTimeline } from '../../../components/HistoryTimeline';
import { InfoTip } from '../../../components/InfoTip';
import { LoadingRecord } from '../../../components/LoadingRecord';
import { AuthorCommentBlock } from '../../../components/AuthorCommentBlock';
import { NotFoundView } from '../../../components/NotFoundView';
import { StatusTag } from '../../../components/StatusTag';
import {
  DiffDropped,
  DiffLegend,
  DiffText,
  ValueChange
} from '../../../components/ReviewDiff';
import { SubmitEvidenceForm } from '../../../components/SubmitEvidenceForm';
import { CONTACT_ADDRESS } from '../../../data/protocol';
import {
  hasDiff,
  hasResolutionDiff,
  RESOLVED_FIELD_LABEL,
  REVIEWED_FIELD_LABEL,
  VERDICT_LABEL,
  WORDING_STRENGTH_LABEL,
  type Account,
  type Case,
  type EvidenceItem
} from '../../../data/types';
import { formatDate } from '../../../lib/format';

/* ------------------------------------------------------------------------- *
 * Stages are routes, not state.
 *
 * /cases/<id>            the console at rest
 * /cases/<id>/criteria   the conditions, fixed in advance
 * /cases/<id>/evidence   what the finding rests on
 * /cases/<id>/history    the case history board
 * /cases/<id>/review     what a person changed in the drafts
 * /cases/<id>/record     the accession card
 *
 * Real addresses, so back and forward are the browser's own, every stage is
 * linkable, and Next prefetches the next place before it is asked for. No
 * history is pushed by hand, because none has to be.
 *
 * The stages are a `[view]` segment beside the static `procedure` route,
 * which Next matches first, so /procedure stays the methods appendix it was.
 * Two route files share this component rather than one optional catch-all:
 * Next 15.5 also emits a type entry for a catch-all's base path, pointing at
 * a page file the catch-all makes unnecessary, and the build then fails
 * type-checking its own generated types.
 * ------------------------------------------------------------------------- */

const STAGES = [
  'criteria',
  'evidence',
  'history',
  'review',
  'record'
] as const;
type Stage = (typeof STAGES)[number];

/**
 * Whether a scheduled review date is a real schedule rather than a far-future
 * sentinel. A review can legitimately land after the deadline — evidence often
 * publishes late — but not years after it; ISO dates compare as strings.
 */
function plausibleReviewDate(review: string, deadline?: string): boolean {
  if (!deadline) return true;
  const horizon = `${Number(deadline.slice(0, 4)) + 2}${deadline.slice(4)}`;
  return review <= horizon;
}

/** "a", "a and b", "a, b, and c". */
function joinList(names: string[]): string {
  if (names.length <= 1) return names.join('');
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.slice(0, -1).join(', ')}, and ${names[names.length - 1]}`;
}

/**
 * The gloss only — the state's name is already on the tag beside it, and
 * printing it twice made the sentence read like a stutter.
 */
const RESOLUTION_GLOSS: Record<string, string> = {
  unresolved: 'the resolution period is still open',
  'criteria-met': 'the event satisfied the case’s published criteria',
  'criteria-not-met': 'the event did not satisfy the case’s published criteria',
  inconclusive: 'public information does not support a reliable determination'
};

/**
 * The author's side of the record: where they stand, and what they said.
 *
 * Top matter, above the case's own frame rather than inside it. One unit
 * rather than two: the stance is a single line above the comment, because the
 * comment is the author's reasons and restating them in a prose panel says the
 * same thing twice at greater length. Where there is no comment the line
 * stands alone; where the author has confirmed, or hasn't been asked yet,
 * there is no line and only the comment shows.
 */
const STANCE_NOTE: Record<string, { label: string; detail?: string }> = {
  disputed: {
    label: 'The interpretation rejected by the author'
  },
  unconfirmed: {
    label: 'The interpretation not confirmed by the author',
    detail: 'This reading is ours, not theirs'
  }
};

function AuthorResponse({ record }: { record: Case }) {
  const note = STANCE_NOTE[record.confirmation];
  const comment = record.authorComment;
  if (!note && !comment) return null;
  return (
    <section
      className={`author-response${note && comment ? ' author-response--joined' : ''}`}
      aria-labelledby="author-response-heading"
    >
      <h2 className="u-visually-hidden" id="author-response-heading">
        The author’s response
      </h2>
      {note && (
        <p className="stance-note">
          <span className="stance-note__label">{note.label}</span>
          {note.detail || !comment ? (
            <>
              <span aria-hidden="true">·</span>
              <span className="stance-note__detail">
                {note.detail || 'No comment was added'}
              </span>
            </>
          ) : undefined}
          <span aria-hidden="true">·</span>
          <Link href="/protocol">Protocol</Link>
        </p>
      )}
      {comment && (
        <AuthorCommentBlock comment={comment} caseId={record.caseId} />
      )}
    </section>
  );
}

/**
 * The way into a stage: a channel across the bay rather than a button.
 *
 * A label, a mono readout of what waits there, and a mark that steps toward
 * the reader on hover. Rules above and below make it part of the instrument's
 * structure instead of a control dropped onto it.
 */
function Channel({
  href,
  label,
  readout
}: {
  href: string;
  label: string;
  readout?: string;
}) {
  return (
    <Link className="bay-run" href={href}>
      <span className="bay-run__label">{label}</span>
      {readout && <span className="bay-run__readout u-num">{readout}</span>}
      <span className="bay-run__mark" aria-hidden="true">
        →
      </span>
    </Link>
  );
}

/* ------------------------------------------------------------------------- *
 * The console at rest.
 * ------------------------------------------------------------------------- */

function ReadingBay({ record, base }: { record: Case; base: string }) {
  const open = !record.resolution || record.resolution === 'unresolved';
  const criteria = record.criteria ?? [];
  const edit = record.reviewEdit;
  return (
    <section className="bay bay--reading" aria-labelledby="bay-reading">
      <h2 className="bay__label" id="bay-reading">
        The reading
        <InfoTip label="How this interpretation was arrived at">
          Posts rarely state a precise prediction. This is the reading an
          ordinary reader could take from the words, under the{' '}
          <Link href="/protocol">rules</Link> — never a claim about what the
          author privately meant.
        </InfoTip>
      </h2>
      <p className="bay__reading">{record.interpretation}</p>
      <dl className="readouts">
        {record.wordingStrength && (
          <div className="readouts__item">
            <dt>
              Wording
              <InfoTip label="What strength of wording means">
                How categorical or qualified the prediction’s wording looks to
                us, based solely on the statement’s language. We don’t know the
                author’s actual confidence.
              </InfoTip>
            </dt>
            <dd>{WORDING_STRENGTH_LABEL[record.wordingStrength]}</dd>
          </div>
        )}
        {record.deadline && (
          <div className="readouts__item">
            <dt>Deadline</dt>
            <dd>{formatDate(record.deadline)}</dd>
          </div>
        )}
        {/* The next review is shown separately from the deadline, and only
            while the case is open. Collapsing the two would make a
            rescheduled check look like a moved goalpost, which is the one
            thing the deadline must never be. A date decades past the deadline
            is a scheduling sentinel, not a schedule — printed, it reads as
            broken data, so it is suppressed. */}
        {record.reviewDate &&
          open &&
          plausibleReviewDate(record.reviewDate, record.deadline) && (
            <div className="readouts__item">
              <dt>Next review</dt>
              <dd>{formatDate(record.reviewDate)}</dd>
            </div>
          )}
      </dl>
      <div className="bay__channels">
        {criteria.length > 0 && (
          <Channel
            href={`${base}/criteria`}
            label="Resolution criteria"
            readout={`${criteria.length} ${criteria.length === 1 ? 'condition' : 'conditions'}`}
          />
        )}
        {/* Counts both edits, because the stage shows both: a case whose
            resolution alone was amended still has review to disclose, and
            keying this to the interpretation's edit hid the stage entirely. */}
        {(edit || record.resolutionEdit) && (
          <Channel
            href={`${base}/review`}
            label="What review changed"
            readout={amendedFields(record)}
          />
        )}
      </div>
    </section>
  );
}

/** How many published fields review amended, across the reading and the outcome. */
function amendedFields(record: Case): string {
  const count =
    (record.reviewEdit?.changed.length ?? 0) +
    (record.resolutionEdit?.changed.length ?? 0);
  return count === 0 ? 'nothing' : `${count} ${count === 1 ? 'field' : 'fields'}`;
}

function DispositionBay({ record, base }: { record: Case; base: string }) {
  const state = record.resolution ?? 'unresolved';
  const sources =
    (record.supportingEvidence?.length ?? 0) +
    (record.contradictoryEvidence?.length ?? 0);
  const decided = Boolean(state !== 'unresolved');
  // An open case usually carries the fields with nothing in them yet, and
  // "0 sources →" invites a journey to a page that says nothing. A decided
  // one is the opposite case: a finding resting on nothing published has to
  // say so, on a record whose whole claim is that it can be checked.
  const hasEvidence = sources > 0 || decided;
  return (
    <section className="bay bay--disposition" aria-labelledby="bay-disposition">
      <h2 className="bay__label" id="bay-disposition">
        Resolution
      </h2>
      <p className="bay__verdict">
        <StatusTag state={state} />
      </p>
      <p className="bay__basis">
        {record.resolutionBasis ?? RESOLUTION_GLOSS[state]}
      </p>
      {record.resolutionDate && (
        <p className="u-small u-num">
          Approved {formatDate(record.resolutionDate)}
        </p>
      )}
      <p className="u-small bay__scope">
        This says only whether the criteria published in advance were met.
      </p>
      <div className="bay__channels">
        {hasEvidence && (
          <Channel
            href={`${base}/evidence`}
            label="What this rests on"
            readout={
              sources === 0
                ? 'none recorded'
                : `${sources} ${sources === 1 ? 'source' : 'sources'}`
            }
          />
        )}
      </div>
      <div className="bay__actions">
        <SubmitEvidenceForm caseId={record.caseId} />
      </div>
      <p className="u-small bay__rules">
        <Link href="/protocol">
          Rules, version {record.protocolVersion.replace(/^v/, '')} · how this
          works
        </Link>
      </p>
    </section>
  );
}

/**
 * A case with no published interpretation: still in review, or closed because
 * review found no prediction in the statement to record. The closure carries
 * the difference, in the moderator's own stated words.
 */
function PendingBays({ record }: { record: Case }) {
  const closure = record.closure;
  return (
    <>
      <section className="bay bay--reading" aria-labelledby="bay-pending">
        <h2 className="bay__label" id="bay-pending">
          {closure ? 'Closed — no recordable prediction' : 'Under review'}
        </h2>
        {closure ? (
          <>
            <p className="bay__reading">{closure.basis}</p>
            <p className="u-small bay__scope">
              This case is closed. No interpretation was ever published, and
              nothing here says anything about the statement beyond that it was
              read and found to contain no prediction this record could track.
            </p>
          </>
        ) : (
          <p className="bay__reading">
            This submission is being reviewed. Nothing is published here until a
            person approves an interpretation.
          </p>
        )}
      </section>
      <section className="bay bay--disposition" aria-labelledby="bay-status">
        <h2 className="bay__label" id="bay-status">
          Status
        </h2>
        <dl className="readouts">
          <div className="readouts__item">
            <dt>Submitted</dt>
            <dd>{formatDate(record.submittedAt)}</dd>
          </div>
          {closure && (
            <div className="readouts__item">
              <dt>Closed</dt>
              <dd>{formatDate(closure.date)}</dd>
            </div>
          )}
        </dl>
        <p className="u-small bay__rules">
          <Link href="/protocol">
            Rules, version {record.protocolVersion.replace(/^v/, '')} · how this
            works
          </Link>
        </p>
      </section>
    </>
  );
}

/**
 * The case-history strip: the case's own shape, always on.
 *
 * Every step the case took as a mark on one line, in the board's own
 * grammar — filled where the case's substance changed, open where it only
 * moved along, stance-tinted where the author's position did. It is a readout
 * and a door at once: the whole strip travels to the board.
 */
function HistoryStrip({ record, base }: { record: Case; base: string }) {
  const steps = record.history.filter((event) => event.kind !== 'author-comment');
  const marks = [
    ...steps.map((event) => ({
      kind: event.kind ?? 'administrative',
      sealed: event.sealed,
      date: event.date,
      title: event.title
    })),
    ...(record.revisions ?? []).map((revision) => ({
      kind: 'administrative',
      sealed: false,
      date: revision.date,
      title: 'Interpretation superseded'
    }))
  ].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  if (marks.length === 0) return null;
  return (
    <Link className="strip" href={`${base}/history`}>
      <span className="strip__label">Case history</span>
      <span className="strip__track" aria-hidden="true">
        {marks.map((mark, index) => (
          <span
            className="strip__mark"
            data-kind={mark.kind}
            data-sealed={mark.sealed || undefined}
            key={`${mark.date}-${index}`}
          />
        ))}
      </span>
      <span className="strip__readout u-num">
        {formatDate(marks[0].date)} → {formatDate(marks[marks.length - 1].date)}
        <span className="strip__count">
          {marks.length} {marks.length === 1 ? 'step' : 'steps'}
        </span>
      </span>
      <span className="strip__mark-open" aria-hidden="true">
        →
      </span>
    </Link>
  );
}

function Console({
  record,
  account,
  base
}: {
  record: Case;
  account: Account | null;
  base: string;
}) {
  return (
    <>
      <div className="console">
        <div className="console__band">
          <Link href="/cases" className="console__back">
            ← All cases
          </Link>
          <span className="console__id u-num">{record.caseId}</span>
          <ConfirmationTag
            state={record.confirmation}
            closed={Boolean(record.closure)}
          />
        </div>
        <div className="console__head">
          <h1 className="console__title">{record.title}</h1>
          <p className="console__source">
            <Link href={`/account/${record.account}`}>
              {account
                ? `${account.name} (@${record.account})`
                : `@${record.account}`}
            </Link>
            <span className="u-num">
              Statement posted {formatDate(record.sourceDate)}
            </span>
            <a href={record.sourceUrl}>Source ↗</a>
          </p>
        </div>
        <div className="console__bays">
          {record.interpretation ? (
            <>
              <ReadingBay record={record} base={base} />
              <DispositionBay record={record} base={base} />
            </>
          ) : (
            <PendingBays record={record} />
          )}
        </div>
        <div className="console__foot">
          <HistoryStrip record={record} base={base} />
          <Link className="console__aside" href={`${base}/record`}>
            Record details →
          </Link>
        </div>
      </div>
    </>
  );
}

/* ------------------------------------------------------------------------- *
 * The stages. Each is its own instrument, not a pane of one.
 * ------------------------------------------------------------------------- */

function StageFrame({
  title,
  lede,
  base,
  children
}: {
  title: string;
  lede?: ReactNode;
  base: string;
  children: ReactNode;
}) {
  return (
    <section className="stage" aria-labelledby="stage-title">
      <div className="stage__bar">
        <h2 className="stage__title" id="stage-title">
          {title}
        </h2>
        <Link className="stage__close" href={base}>
          Close ✕
        </Link>
      </div>
      {lede && <p className="stage__lede">{lede}</p>}
      <div className="stage__body">{children}</div>
    </section>
  );
}

/** The conditions, as a specification sheet: each one numbered and standing alone. */
function CriteriaStage({ record, base }: { record: Case; base: string }) {
  const criteria = record.criteria ?? [];
  const amended = record.reviewEdit?.changed.includes('criteria');
  return (
    <StageFrame
      title="Resolution criteria"
      base={base}
      lede={
        <>
          Fixed when the case was published, before the outcome was known. The
          resolution says only whether these were met — nothing wider.
        </>
      }
    >
      <ol className="sheet">
        {criteria.map((criterion, index) => (
          <li className="sheet__row" key={criterion}>
            <span className="sheet__ordinal u-num" aria-hidden="true">
              {String(index + 1).padStart(2, '0')}
            </span>
            <p className="sheet__text">{criterion}</p>
          </li>
        ))}
      </ol>
      <dl className="readouts readouts--wide">
        {record.deadline && (
          <div className="readouts__item">
            <dt>Deadline</dt>
            <dd>{formatDate(record.deadline)}</dd>
          </div>
        )}
        {record.publishedAt && (
          <div className="readouts__item">
            <dt>Fixed on</dt>
            <dd>{formatDate(record.publishedAt)}</dd>
          </div>
        )}
        <div className="readouts__item">
          <dt>Rules</dt>
          <dd>
            <Link href="/protocol">
              Version {record.protocolVersion.replace(/^v/, '')}
            </Link>
          </dd>
        </div>
      </dl>
      {amended && (
        <p className="u-small">
          Review amended these conditions before publication.{' '}
          <Link href={`${base}/review`}>See what changed →</Link>
        </p>
      )}
    </StageFrame>
  );
}

function EvidenceColumn({
  heading,
  items,
  side
}: {
  heading: string;
  items: EvidenceItem[];
  side: 'supporting' | 'contradictory';
}) {
  const ORIGIN_LABEL: Record<EvidenceItem['origin'], string> = {
    submitted: 'submitted',
    'independent-search': 'independent search',
    moderator: 'review'
  };
  return (
    <div className="balance__side" data-side={side}>
      <p className="balance__head">
        <span className="balance__count u-num">{items.length}</span>
        <span className="balance__heading">{heading}</span>
      </p>
      {items.length === 0 ? (
        <p className="balance__empty">None recorded.</p>
      ) : (
        <ul className="balance__list">
          {items.map((item) => (
            <li className="balance__item" key={item.url ?? item.title}>
              <p className="balance__title">
                {item.url ? <a href={item.url}>{item.title}</a> : item.title}
              </p>
              <p className="balance__source">
                {item.source} ·{' '}
                <span className="u-num">{formatDate(item.date)}</span> · via{' '}
                {ORIGIN_LABEL[item.origin]}
              </p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** The sources, weighed: what supported the finding against what cut the other way. */
function EvidenceStage({ record, base }: { record: Case; base: string }) {
  const supporting = record.supportingEvidence ?? [];
  const contradictory = record.contradictoryEvidence ?? [];
  return (
    <StageFrame
      title="What the finding rests on"
      base={base}
      lede={
        <>
          Published as a set when a moderator approved the resolution the
          sources document — a person decided, rather than vetting each entry
          one by one.
        </>
      }
    >
      <div className="balance">
        <EvidenceColumn
          heading="Supporting"
          items={supporting}
          side="supporting"
        />
        <EvidenceColumn
          heading="Contradictory"
          items={contradictory}
          side="contradictory"
        />
      </div>
      <div className="balance__foot">
        <p className="bay__verdict">
          <StatusTag state={record.resolution ?? 'unresolved'} />
        </p>
        <p className="u-small">
          {record.resolutionBasis ??
            RESOLUTION_GLOSS[record.resolution ?? 'unresolved']}
        </p>
        <SubmitEvidenceForm caseId={record.caseId} />
      </div>
    </StageFrame>
  );
}

/** What a person changed in the drafts, set as a proof galley with marginal notes. */
function ReviewStage({ record, base }: { record: Case; base: string }) {
  const interp = record.reviewEdit;
  const reso = record.resolutionEdit;
  const anyDiff = Boolean(
    (interp && hasDiff(interp)) || (reso && hasResolutionDiff(reso))
  );
  return (
    <StageFrame
      title="What review changed"
      base={base}
      lede={
        <>
          Drafted by LLMs (see the{' '}
          <Link href={`/cases/${record.caseId}/procedure`}>prompts</Link>),
          reviewed by a person before anything published. Text review added is
          marked where it stands; text review cut is only located, never
          reproduced — it is unreviewed model prose about a named person.
        </>
      }
    >
      {interp && interp.changed.length === 0 && (
        <p className="u-small">
          The reviewer approved the draft as written — no changes.
        </p>
      )}
      {interp && interp.changed.length > 0 && !hasDiff(interp) && (
        <p className="u-small">
          Amended by review:{' '}
          {joinList(interp.changed.map((field) => REVIEWED_FIELD_LABEL[field]))}.
          This record predates the kept diff, so only the fields can be named.
        </p>
      )}
      <div className="galley">
        {interp?.titleDiff && (
          <div className="galley__block">
            <p className="galley__note">Summary line · amended</p>
            <p className="galley__text galley__text--display">
              <DiffText segments={interp.titleDiff} />
            </p>
          </div>
        )}
        {interp?.interpretationDiff && (
          <div className="galley__block">
            <p className="galley__note">Interpretation · amended</p>
            <p className="galley__text">
              <DiffText segments={interp.interpretationDiff} />
            </p>
          </div>
        )}
        {interp?.criteriaDiff && (
          <div className="galley__block">
            <p className="galley__note">Criteria · amended</p>
            <ul className="galley__list">
              {interp.criteriaDiff.map((segments, index) =>
                segments.length === 1 && segments[0].kind === 'cut' ? (
                  <DiffDropped key={`dropped-${index}`} />
                ) : (
                  <li key={index}>
                    <DiffText segments={segments} />
                  </li>
                )
              )}
            </ul>
          </div>
        )}
        {interp?.wordingStrengthFrom && record.wordingStrength && (
          <div className="galley__block">
            <p className="galley__note">Wording · reclassified</p>
            <div className="galley__text">
              <ValueChange
                from={WORDING_STRENGTH_LABEL[interp.wordingStrengthFrom]}
                to={WORDING_STRENGTH_LABEL[record.wordingStrength]}
              />
            </div>
          </div>
        )}
        {interp?.deadlineFrom && record.deadline && (
          <div className="galley__block">
            <p className="galley__note">Deadline · corrected</p>
            <div className="galley__text">
              <ValueChange
                from={formatDate(interp.deadlineFrom)}
                to={formatDate(record.deadline)}
              />
            </div>
          </div>
        )}
        {reso?.outcomeFrom && record.resolution && (
          <div className="galley__block">
            <p className="galley__note">Outcome · overruled</p>
            <div className="galley__text">
              <ValueChange
                from={VERDICT_LABEL[reso.outcomeFrom] ?? reso.outcomeFrom}
                to={VERDICT_LABEL[record.resolution] ?? record.resolution}
              />
            </div>
          </div>
        )}
        {reso?.basisDiff && (
          <div className="galley__block">
            <p className="galley__note">Stated basis · amended</p>
            <p className="galley__text">
              <DiffText segments={reso.basisDiff} />
            </p>
          </div>
        )}
      </div>
      {reso && !hasResolutionDiff(reso) && (
        <p className="u-small">
          The resolution was amended by review:{' '}
          {joinList(reso.changed.map((field) => RESOLVED_FIELD_LABEL[field]))}.
          This record predates the kept diff, so only the fields can be named.
        </p>
      )}
      {!reso && record.resolution && record.resolution !== 'unresolved' && (
        <p className="u-small">
          The resolution was recorded by a moderator directly; no model panel
          proposal preceded that decision.
        </p>
      )}
      {anyDiff && <DiffLegend />}
    </StageFrame>
  );
}

/** The board, given the whole frame — it is the one instrument that wants room. */
function HistoryStage({ record, base }: { record: Case; base: string }) {
  return (
    <StageFrame
      title="Case history"
      base={base}
      lede={
        <>
          Every step this case took, oldest first. Drag the board, or use the
          arrow keys; superseded wording is filed at the moment it was
          replaced.
        </>
      }
    >
      <HistoryTimeline events={record.history} revisions={record.revisions} />
    </StageFrame>
  );
}

/**
 * The accession card: what this record is, as an archive would file it.
 *
 * A stamped card rather than a definition list — dates and identifiers are
 * the whole content here, so they are set in mono and ruled into a register
 * that can be read down the column. Flat, like everything else: the header
 * band and the rules do the separating.
 */
function RecordStage({ record, base }: { record: Case; base: string }) {
  const entries: Array<{ term: string; value: ReactNode; figure?: boolean }> = [
    { term: 'Accession', value: record.caseId, figure: true },
    { term: 'Account', value: `@${record.account}`, figure: true },
    {
      term: 'Statement posted',
      value: formatDate(record.sourceDate),
      figure: true
    },
    { term: 'Submitted', value: formatDate(record.submittedAt), figure: true },
    ...(record.publishedAt
      ? [
          {
            term: 'Published',
            value: formatDate(record.publishedAt),
            figure: true
          }
        ]
      : []),
    ...(record.resolutionDate
      ? [
          {
            term: 'Resolved',
            value: formatDate(record.resolutionDate),
            figure: true
          }
        ]
      : []),
    ...(record.closure
      ? [
          {
            term: 'Closed',
            value: formatDate(record.closure.date),
            figure: true
          }
        ]
      : []),
    {
      term: 'Source',
      value: <a href={record.sourceUrl}>{record.sourceUrl}</a>,
      figure: true
    },
    ...(record.draftMeta
      ? [
          {
            term: 'Researched by',
            value: `${record.draftMeta.models.join(', ')} · reconciled by ${record.draftMeta.aggregatedBy}${
              record.draftMeta.searchUsed === undefined
                ? ''
                : record.draftMeta.searchUsed
                  ? ' · read the source post with live search'
                  : ' · no live search available, drafted from the link alone'
            }`
          }
        ]
      : []),
    {
      term: 'Rules',
      value: (
        <Link href="/protocol">
          Version {record.protocolVersion.replace(/^v/, '')} · how this works
        </Link>
      )
    }
  ];
  return (
    <StageFrame title="Record details" base={base}>
      <dl className="accession">
        {entries.map((entry) => (
          <div className="accession__row" key={entry.term}>
            <dt>{entry.term}</dt>
            <dd data-figure={entry.figure || undefined}>{entry.value}</dd>
          </div>
        ))}
      </dl>
      <p className="contact-note">
        Something wrong here, or want this case corrected or removed? Write to{' '}
        <span className="u-mono">{CONTACT_ADDRESS}</span>. We aim to reply
        within one business day. Every request gets a reasoned answer, which may
        still be no — see the <Link href="/privacy">privacy page</Link>.
      </p>
    </StageFrame>
  );
}

/** The console, compacted to a head band while a stage holds the frame. */
function ConsoleBand({
  record,
  base
}: {
  record: Case;
  base: string;
}) {
  return (
    <div className="console console--band">
      <div className="console__band">
        <Link href={base} className="console__back">
          ← The case
        </Link>
        <span className="console__id u-num">{record.caseId}</span>
        <ConfirmationTag
          state={record.confirmation}
          closed={Boolean(record.closure)}
        />
        {record.resolution && <StatusTag state={record.resolution} />}
      </div>
      {/* Still the case's own page, so the case still owns its heading; the
          stage's title is the section under it. */}
      <h1 className="console__band-title">{record.title}</h1>
    </div>
  );
}

export function CaseConsole() {
  const params = useParams<{ id: string; view?: string }>();
  const record = useQuery(api.cases.get, { caseId: params.id });
  const account = useQuery(
    api.accounts.get,
    record ? { handle: record.account } : 'skip'
  );

  const requested = params.view;
  const stage = !requested
    ? null
    : (STAGES as readonly string[]).includes(requested)
      ? (requested as Stage)
      : 'unknown';

  if (stage === 'unknown') return <NotFoundView />;
  if (record === undefined) return <LoadingRecord />;
  if (record === null) return <NotFoundView />;

  const base = `/cases/${record.caseId}`;
  const author: Account | null = account ?? null;

  // What is reachable is exactly what the console links, never merely what the
  // record still holds. A withdrawn case keeps its resolution edit and its
  // evidence lists while the console falls back to the pending bays, so
  // anything keyed to that data alone would leave published material standing
  // at an address with no way in and no way back to it.
  const published = Boolean(record.interpretation);
  const decided = Boolean(record.resolution && record.resolution !== 'unresolved');
  const sources =
    (record.supportingEvidence?.length ?? 0) +
    (record.contradictoryEvidence?.length ?? 0);
  const available: Record<Stage, boolean> = {
    criteria: (record.criteria?.length ?? 0) > 0,
    evidence: published && (sources > 0 || decided),
    history: record.history.length > 0,
    review: published && Boolean(record.reviewEdit || record.resolutionEdit),
    record: true
  };
  if (stage && !available[stage]) return <NotFoundView />;

  return (
    <div className="container container--console">
      {stage ? (
        <ConsoleBand record={record} base={base} />
      ) : (
        <>
          <AuthorResponse record={record} />
          <Console record={record} account={author} base={base} />
        </>
      )}

      {stage === 'criteria' && <CriteriaStage record={record} base={base} />}
      {stage === 'evidence' && <EvidenceStage record={record} base={base} />}
      {stage === 'history' && <HistoryStage record={record} base={base} />}
      {stage === 'review' && <ReviewStage record={record} base={base} />}
      {stage === 'record' && <RecordStage record={record} base={base} />}

      {/* The author's own controls, shown only to the signed-in author, and
          only on the console — their rights are not a stage to visit. */}
      {!stage && (
        <AuthorPanel
          caseId={record.caseId}
          account={record.account}
          confirmation={record.confirmation}
          hasInterpretation={Boolean(record.interpretation)}
          comment={record.authorComment}
          participation={author?.participation ?? null}
        />
      )}

      {/* And the line for the author who has not answered — signed-out
          readers only, and only where the record holds nothing from them.
          Suppressed before there is an interpretation: there would be
          nothing to confirm or reject, and the panel behind the sign-in
          would offer only the comment box. */}
      {!stage &&
        published &&
        record.confirmation === 'unconfirmed' &&
        !record.authorComment && <AuthorInvite account={record.account} />}

      {!stage && (
        <p className="console__contact u-small">
          Something wrong here? Write to{' '}
          <span className="u-mono">{CONTACT_ADDRESS}</span> — see{' '}
          <Link href={`${base}/record`}>record details</Link> for the full
          notice.
        </p>
      )}
    </div>
  );
}
