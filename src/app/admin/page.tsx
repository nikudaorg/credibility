'use client'

import Link from 'next/link'
import { useMutation, useQuery } from 'convex/react'
import { ConvexError } from 'convex/values'
import { useEffect, useState, type FormEvent } from 'react'
import { api } from '../../../convex/_generated/api'
import type { Doc, Id } from '../../../convex/_generated/dataModel'
import { LoadingRecord } from '../../components/LoadingRecord'

type Run = Doc<'panelRuns'>

/**
 * Every moderator action goes through one of these, and every one of them
 * reports back.
 *
 * The queue used to swallow its own outcomes: `run` set an error on failure
 * and said nothing at all on success, so a click that worked and a click that
 * silently did nothing were indistinguishable from the outside.
 *
 * The report lands in one page-level bar rather than beside the control that
 * started it, because most of these controls stop existing the moment they
 * succeed — approving a draft removes the approve form, deciding a resolution
 * takes the whole request out of the queue — and a confirmation rendered
 * inside them would unmount in the same tick it appeared. So every message
 * names its own subject instead of relying on position to say what it is
 * about.
 */
type Note = { kind: 'done' | 'error'; text: string }

type Actions = {
  /** `done` is the sentence reported when the action lands. It must name its subject. */
  run: (key: string, action: () => Promise<unknown>, done: string) => void
  /** The control currently working, so only that one shows a pending label. */
  busy: string | null
}

function errorMessage(err: unknown): string {
  return err instanceof ConvexError && typeof err.data === 'object' && err.data !== null
    ? String((err.data as { message?: string }).message ?? 'Something went wrong.')
    : 'Something went wrong.'
}

/**
 * The outcome of the last action, held until the next one or until dismissed.
 *
 * Anchored to the viewport because the queue is long: an action taken on the
 * fortieth row must not report to the top of the page. It does not fade out on
 * a timer — a confirmation that erases itself leaves exactly the doubt it was
 * added to remove.
 */
function StatusBar({ note, onDismiss }: { note: Note | null; onDismiss: () => void }) {
  if (!note) return null
  return (
    <div className="admin-status" role="status" aria-live="polite">
      <p className={`admin-status__text${note.kind === 'error' ? ' admin-status__text--error' : ''}`}>
        {note.text}
      </p>
      <button type="button" className="admin-status__dismiss" onClick={onDismiss}>
        Dismiss
      </button>
    </div>
  )
}

/* --- Runs in flight -------------------------------------------------------- */

/** Mirrors `panelJobStatus` in convex/admin.ts. */
type Job = { state: 'queued' | 'running' | 'failed'; startedAt: number; error?: string }

/**
 * Whether a run is still going. A failed job stays on the row so the failure
 * can be read, but it is emphatically not in flight — rerunning is the whole
 * response to one, so it must not lock the button that does it.
 */
function inFlight(job: Job | undefined): boolean {
  return job !== undefined && job.state !== 'failed'
}

/** A clock that ticks while a run is in flight, so "how long" stays true. */
function useTicker(active: boolean): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!active) return
    const id = setInterval(() => setNow(Date.now()), 5000)
    return () => clearInterval(id)
  }, [active])
  return now
}

function elapsed(since: number, now: number): string {
  const seconds = Math.max(0, Math.round((now - since) / 1000))
  if (seconds < 90) return `${seconds}s`
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return `${minutes} min`
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`
}

/**
 * What a scheduled panel run is doing, while it does it.
 *
 * The mutation that starts a run returns in milliseconds; the run itself takes
 * minutes. Without this the queue looked identical either side of the click,
 * so the only way to learn whether anything had started was to wait and
 * reload — and the natural response to that, clicking again, used to stack a
 * second run on the same case. The state comes from the scheduler's own row,
 * so a run that dies outright reports failed here rather than reading as
 * "running" forever.
 */
function PanelJobStatus({ job }: { job: Job }) {
  const running = job.state !== 'failed'
  const now = useTicker(running)

  if (!running) {
    return (
      <p className="admin-job admin-job--failed" role="status">
        <strong>Panel run failed.</strong> {job.error ?? 'The scheduler reported no detail.'} Nothing
        was written to the case; rerunning is safe.
      </p>
    )
  }

  return (
    <p className="admin-job" role="status">
      <span className="admin-job__bar" aria-hidden="true" />
      <span>
        {job.state === 'queued' ? 'Panel run queued' : 'Panel running'} — {elapsed(job.startedAt, now)}{' '}
        so far. Two researchers and a synthesizer; a few minutes is normal. This line clears itself
        when the result lands.
      </span>
    </p>
  )
}

function money(value: number): string {
  return value < 0.01 ? `${(value * 100).toFixed(2)}¢` : `$${value.toFixed(2)}`
}

/** What the panel actually did, and what it cost — one line, always shown. */
function RunFooter({ run }: { run: Run }) {
  const searches = run.usage.reduce((sum, u) => sum + u.webSearches + u.xSearches, 0)
  const live = run.usage.some((u) => u.searchUsed)
  return (
    <p className="admin-list__meta">
      <span>{live ? `${searches} live searches` : 'no live search — model knowledge only'}</span>
      <span>{money(run.costUsd)}</span>
    </p>
  )
}

/**
 * The case file (the architecture's §7 review surface).
 *
 * Both researcher reports in full, then the synthesis — in that order
 * deliberately. A reviewer who sees only the
 * recommendation cannot tell a unanimous panel from a split one, and a split
 * panel is exactly the case where reading the source post yourself is worth
 * the minute it takes.
 */
function InterpretationPanel({ run }: { run: Run }) {
  const reports = run.interpretationReports ?? []
  const synthesis = run.interpretationSynthesis
  if (reports.length === 0) return null

  return (
    <div className="admin-list__context">
      {reports.map((report, index) => (
        <div key={`${report.model}-${index}`}>
          <p>
            <strong>
              Researcher {String.fromCharCode(65 + index)} — {report.model}
            </strong>{' '}
            {report.searchUsed ? '(live search)' : '(no live search)'}:{' '}
            {report.classification === 'prediction' ? 'prediction' : 'no recordable prediction'}
          </p>
          {report.interpretation && <p>{report.interpretation}</p>}
          {report.criteria.length > 0 && (
            <ul>
              {report.criteria.map((criterion, i) => (
                <li key={i}>{criterion}</li>
              ))}
            </ul>
          )}
          {report.deadline && <p>Deadline {report.deadline}</p>}
          <p>{report.reasoning}</p>
          {report.contextUsed && <p>Context that changed the reading: {report.contextUsed}</p>}
          {report.ambiguities && <p>Unresolved ambiguities: {report.ambiguities}</p>}
          {report.sources.length > 0 && <p>Sources: {report.sources.join(', ')}</p>}
        </div>
      ))}

      {synthesis && (
        <p>
          <strong>Synthesis — {synthesis.model}</strong>: {synthesis.reasoning}
        </p>
      )}
      <RunFooter run={run} />
    </div>
  )
}

/**
 * Approve, with the text editable first.
 *
 * The protocol says a person reviewed and approved the interpretation, the
 * criteria, and the deadline. A gate offering only accept-verbatim or discard
 * makes that person a rubber stamp on model output; being able to fix a
 * clumsy clause without throwing away a sound reading is what makes the
 * approval a real editorial act. Whether anything changed is recorded.
 */
function DraftForm({
  record,
  actions,
}: {
  record: { caseId: string; draft: NonNullable<Doc<'cases'>['draft']>; reviewDate?: string }
  actions: Actions
}) {
  const approve = useMutation(api.admin.approveDraft)
  const draft = record.draft
  const key = `approve-${record.caseId}`

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const criteria = String(data.get('criteria') ?? '')
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
    const strength = String(data.get('wordingStrength') ?? '')
    void actions.run(
      key,
      () =>
        approve({
          caseId: record.caseId,
          title: String(data.get('title') ?? '').trim(),
          interpretation: String(data.get('interpretation') ?? '').trim(),
          criteria,
          deadline: String(data.get('deadline') ?? '').trim(),
          wordingStrength: strength
            ? (strength as 'highly-qualified' | 'qualified' | 'direct' | 'emphatic')
            : undefined,
          reviewDate: String(data.get('reviewDate') ?? '').trim() || undefined,
        }),
      `${record.caseId}: published. The interpretation is public, and the case history records what review changed.`,
    )
  }

  return (
    <details className="author-panel__details">
      <summary>Review, amend, and publish</summary>
      <form className="author-panel__form" onSubmit={onSubmit}>
        <label className="field__label" htmlFor={`title-${record.caseId}`}>
          Title
        </label>
        <input
          className="field__input"
          id={`title-${record.caseId}`}
          name="title"
          defaultValue={draft.title}
          required
        />

        <label className="field__label" htmlFor={`interpretation-${record.caseId}`}>
          Interpretation
        </label>
        <textarea
          className="field__textarea"
          id={`interpretation-${record.caseId}`}
          name="interpretation"
          defaultValue={draft.interpretation}
          rows={4}
          required
        />

        <label className="field__label" htmlFor={`criteria-${record.caseId}`}>
          Resolution criteria — one per line
        </label>
        <textarea
          className="field__textarea"
          id={`criteria-${record.caseId}`}
          name="criteria"
          defaultValue={draft.criteria.join('\n')}
          rows={4}
          required
        />

        <label className="field__label" htmlFor={`deadline-${record.caseId}`}>
          Deadline — part of the prediction, fixed once published
        </label>
        <input
          className="field__input"
          id={`deadline-${record.caseId}`}
          type="date"
          name="deadline"
          defaultValue={draft.deadline ?? ''}
          required
        />

        <label className="field__label" htmlFor={`strength-${record.caseId}`}>
          Strength of wording
        </label>
        <select
          className="field__input"
          id={`strength-${record.caseId}`}
          name="wordingStrength"
          defaultValue={draft.wordingStrength ?? ''}
        >
          <option value="">not classified</option>
          <option value="highly-qualified">highly qualified</option>
          <option value="qualified">qualified</option>
          <option value="direct">direct</option>
          <option value="emphatic">emphatic</option>
        </select>

        <label className="field__label" htmlFor={`review-${record.caseId}`}>
          Next review — when we look again, not part of the prediction
        </label>
        <input
          className="field__input"
          id={`review-${record.caseId}`}
          type="date"
          name="reviewDate"
          defaultValue={record.reviewDate ?? ''}
        />

        <button type="submit" className="btn btn--secondary btn--small" disabled={actions.busy === key}>
          {actions.busy === key ? 'Publishing…' : 'Publish'}
        </button>
      </form>
    </details>
  )
}

/**
 * Close the case: a person looked, and there is no prediction here to record.
 *
 * Prefilled with the panel's own explanation, on the same reasoning as the
 * draft form above — a gate whose only options are write-it-all-yourself or
 * abandon it makes the reviewer's job harder than approving, which is the
 * wrong incentive on the queue's most common outcome. The moderator edits or
 * replaces the text freely, and whether they did is recorded (see
 * confirmNoPrediction), so the prefill buys convenience without costing the
 * disclosure.
 */
/**
 * Take the whole case off the public site — the complaint and emergency path.
 *
 * Offered in every state, including a case still waiting on its author check,
 * because a legal or safety complaint does not wait for the queue. Reversible
 * from the same row.
 */
function TakeDownForm({ caseId, actions }: { caseId: string; actions: Actions }) {
  const suppress = useMutation(api.admin.suppressCase)
  const key = `suppress-${caseId}`
  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const basis = String(new FormData(event.currentTarget).get('basis') ?? '').trim()
    if (!basis) return
    void actions.run(
      key,
      () => suppress({ caseId, basis }),
      `${caseId}: taken down. The whole case page is off the public site, and can be restored from this row.`,
    )
  }
  return (
    <details className="author-panel__details">
      <summary>Take case down</summary>
      <form className="author-panel__form" onSubmit={onSubmit}>
        <p className="u-small">
          Removes the entire case page, not just the interpretation. Reversible.
        </p>
        <textarea
          className="field__textarea"
          name="basis"
          required
          rows={3}
          maxLength={2000}
          aria-label="Why this case is being taken down"
          placeholder="Why (recorded in the case history)"
        />
        <button type="submit" className="btn btn--secondary btn--small" disabled={actions.busy === key}>
          {actions.busy === key ? 'Taking down…' : 'Take down'}
        </button>
      </form>
    </details>
  )
}

function NoPredictionForm({
  caseId,
  proposed,
  actions,
}: {
  caseId: string
  proposed?: string
  actions: Actions
}) {
  const confirm = useMutation(api.admin.confirmNoPrediction)
  const key = `noprediction-${caseId}`
  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const basis = String(new FormData(event.currentTarget).get('basis') ?? '').trim()
    if (!basis) return
    void actions.run(
      key,
      () => confirm({ caseId, basis }),
      `${caseId}: closed. The case page now reads as closed and carries this basis.`,
    )
  }
  return (
    <details className="author-panel__details">
      <summary>Close — no recordable prediction</summary>
      <form className="author-panel__form" onSubmit={onSubmit}>
        {proposed && (
          <p className="u-small">
            Prefilled with the panel’s own explanation. Edit or replace it — the record notes
            whether it was adopted as written.
          </p>
        )}
        <textarea
          className="field__textarea"
          name="basis"
          required
          rows={4}
          maxLength={2000}
          defaultValue={proposed ?? ''}
          aria-label="Basis for closing this case"
          placeholder="Basis for closing this case (published on the case page)"
        />
        <button type="submit" className="btn btn--secondary btn--small" disabled={actions.busy === key}>
          {actions.busy === key ? 'Closing…' : 'Confirm'}
        </button>
      </form>
    </details>
  )
}

/* --- Resolution ----------------------------------------------------------- */

const VERDICT_LABEL: Record<string, string> = {
  'criteria-met': 'criteria met',
  'criteria-not-met': 'criteria not met',
  inconclusive: 'inconclusive',
  'not-yet-resolvable': 'not yet resolvable',
}

function ResolutionPanel({ run }: { run: Run }) {
  const reports = run.resolutionReports ?? []
  const synthesis = run.resolutionSynthesis
  if (reports.length === 0) return null
  return (
    <div className="admin-list__context">
      {reports.map((report, index) => (
        <div key={`${report.model}-${index}`}>
          <p>
            <strong>
              Researcher {String.fromCharCode(65 + index)} — {report.model}
            </strong>{' '}
            {report.searchUsed ? '(live search)' : '(no live search)'}:{' '}
            {VERDICT_LABEL[report.verdict] ?? report.verdict}
          </p>
          <p>{report.reasoning}</p>
          <p>Supporting: {report.supportingSources.join(', ') || 'none'}</p>
          <p>Contradictory: {report.contradictorySources.join(', ') || 'none'}</p>
          {report.independentSupport && <p>Independence of sources: {report.independentSupport}</p>}
          {report.sourceQuality && <p>Source quality: {report.sourceQuality}</p>}
          {report.uncertainty && <p>Uncertainty: {report.uncertainty}</p>}
          {report.unresolvedIssues && <p>Unresolved issues: {report.unresolvedIssues}</p>}
          {report.expectedResolvingInfo && (
            <p>
              Waiting on: {report.expectedResolvingInfo.what} (expected{' '}
              {report.expectedResolvingInfo.date})
            </p>
          )}
        </div>
      ))}
      {synthesis && (
        <div>
          <p>
            <strong>Synthesis — {synthesis.model}</strong>: proposes{' '}
            {VERDICT_LABEL[synthesis.verdict] ?? synthesis.verdict}. {synthesis.reasoning}
          </p>
          {synthesis.proposedReviewDate && (
            <p>
              Proposes looking again on {synthesis.proposedReviewDate}
              {synthesis.proposedReviewReason ? ` — ${synthesis.proposedReviewReason}` : ''}. The
              deadline is unaffected.
            </p>
          )}
        </div>
      )}
      <RunFooter run={run} />
    </div>
  )
}

type Decision = 'criteria-met' | 'criteria-not-met' | 'inconclusive' | 'reject' | 'reschedule'

const DECISION_DONE: Record<Decision, string> = {
  'criteria-met': 'recorded as criteria met. The outcome and its basis are on the case page.',
  'criteria-not-met': 'recorded as criteria not met. The outcome and its basis are on the case page.',
  inconclusive: 'recorded as inconclusive. The outcome and its basis are on the case page.',
  reject: 'held open. It stays unresolved with a next review scheduled.',
  reschedule: 'next review date set. The published deadline is unchanged.',
}

/**
 * The basis, prefilled from the panel only where the panel argued for *this*
 * decision.
 *
 * Deliberately not prefilled on the other buttons. The synthesizer's reasoning
 * is an argument for the verdict it reached, so dropping it under a different
 * outcome would put text into the record that argues against the thing it is
 * being filed as the basis for.
 */
function proposedBasis(run: Run | null, decision: Decision): string {
  const synthesis = run?.resolutionSynthesis
  if (!synthesis) return ''
  if (decision === 'reschedule') return synthesis.proposedReviewReason ?? ''
  return synthesis.verdict === decision ? synthesis.reasoning : ''
}

function ResolutionQueue({ actions }: { actions: Actions }) {
  const requests = useQuery(api.admin.listResolutionRequests)
  const decide = useMutation(api.admin.decideResolution)

  if (!requests || requests.length === 0) return null

  function onDecide(requestId: Id<'resolutionRequests'>, caseId: string, decision: Decision) {
    return (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault()
      const data = new FormData(event.currentTarget)
      const basis = String(data.get('basis') ?? '').trim()
      if (!basis) return
      const newReviewDate = String(data.get('new-review-date') ?? '').trim() || undefined
      void actions.run(
        `${requestId}-${decision}`,
        () => decide({ requestId, decision, basis, newReviewDate }),
        // Named, because deciding removes this request from the queue: by the
        // time the message shows, the row it came from is gone.
        `${caseId}: ${DECISION_DONE[decision]}`,
      )
    }
  }

  return (
    <section className="section">
      <h2>Resolution reviews</h2>
      <ol className="admin-list">
        {requests.map((request) => (
          <li className="admin-list__row" key={request._id}>
            <div className="admin-list__main">
              <p className="admin-list__title">
                <Link href={`/cases/${request.caseId}`}>{request.caseId}</Link>
              </p>
              <p className="admin-list__meta">
                {request.trigger === 'evidence' ? (
                  <>
                    <span>proposed by @{request.submittedBy}</span>
                    <span>proposes: {request.proposedResolution}</span>
                  </>
                ) : (
                  <span>scheduled review (automatic)</span>
                )}
                <span>{request.status}</span>
                {request.caseDeadline && <span>deadline {request.caseDeadline}</span>}
                {request.caseReviewDate && <span>review due {request.caseReviewDate}</span>}
              </p>
              {request.caseInterpretation && (
                <p className="admin-list__context">
                  <strong>Frozen record:</strong> {request.caseInterpretation}
                </p>
              )}
              {request.caseCriteria && request.caseCriteria.length > 0 && (
                <ul className="admin-list__context">
                  {request.caseCriteria.map((criterion, i) => (
                    <li key={i}>{criterion}</li>
                  ))}
                </ul>
              )}
              {request.trigger === 'evidence' && (
                <>
                  <p className="admin-list__context">{request.explanation}</p>
                  {request.evidenceUrls.length > 0 && (
                    <p className="admin-list__context">Submitted: {request.evidenceUrls.join(', ')}</p>
                  )}
                </>
              )}
              {request.triage && (
                <p className="admin-list__context">
                  Screening ({request.triage.model}): on topic {String(request.triage.onTopic)},
                  checkable {String(request.triage.checkable)}, duplicate{' '}
                  {String(request.triage.duplicate)} — {request.triage.notes}
                </p>
              )}
              {request.panel ? (
                <ResolutionPanel run={request.panel} />
              ) : (
                <p className="admin-list__context">
                  No panel result recorded — screening stopped this request, or no provider was
                  reachable. Decide on the merits.
                </p>
              )}
            </div>
            <div className="admin-list__actions">
              {(['criteria-met', 'criteria-not-met', 'inconclusive', 'reschedule', 'reject'] as const).map(
                (decision) => {
                  const key = `${request._id}-${decision}`
                  const prefill = proposedBasis(request.panel, decision)
                  return (
                    <details className="author-panel__details" key={decision}>
                      <summary>
                        {decision === 'reject'
                          ? 'Decline / hold open'
                          : decision === 'reschedule'
                            ? 'Set next review date'
                            : `Approve: ${decision.replace(/-/g, ' ')}`}
                        {prefill && <span className="admin-list__hint"> — panel’s proposal</span>}
                      </summary>
                      <form
                        className="author-panel__form"
                        onSubmit={onDecide(request._id, request.caseId, decision)}
                      >
                        {decision === 'reschedule' && (
                          <>
                            <p className="u-small">
                              This moves only when the case is looked at again. The published
                              deadline is part of the prediction and does not change.
                            </p>
                            <input
                              className="field__input"
                              type="date"
                              name="new-review-date"
                              required
                              defaultValue={request.panel?.resolutionSynthesis?.proposedReviewDate ?? ''}
                              aria-label="Next review date"
                            />
                          </>
                        )}
                        <textarea
                          className="field__textarea"
                          name="basis"
                          required
                          rows={4}
                          maxLength={2000}
                          defaultValue={prefill}
                          aria-label="Basis for this decision"
                          placeholder="Basis for this decision (published on the case page)"
                        />
                        <button
                          type="submit"
                          className="btn btn--secondary btn--small"
                          disabled={actions.busy === key}
                        >
                          {actions.busy === key ? 'Recording…' : 'Confirm'}
                        </button>
                      </form>
                    </details>
                  )
                },
              )}
            </div>
          </li>
        ))}
      </ol>
    </section>
  )
}

/* --- Metrics -------------------------------------------------------------- */

function percent(value: number | null): string {
  return value === null ? '—' : `${value}%`
}

function PanelMetrics() {
  const metrics = useQuery(api.admin.panelMetrics)
  if (!metrics) return null
  return (
    <section className="section">
      <h2>Panel</h2>
      <p className="u-small">
        What the panel is doing and what a person makes of it. Acceptance and edit rates are the
        only real measure of whether the recommendations are worth reading; agreement rate says how
        much the second provider is contributing.
      </p>
      <p className="admin-list__meta">
        <span>{metrics.interpretationRuns} interpretation runs</span>
        <span>researchers agree {percent(metrics.researcherAgreementRate)}</span>
        <span>no prediction {percent(metrics.noPredictionRate)}</span>
        <span>accepted {percent(metrics.humanAcceptanceRate)}</span>
        <span>amended before publishing {percent(metrics.editRate)}</span>
      </p>
      <p className="admin-list__meta">
        <span>{metrics.resolutionRuns} resolution runs</span>
        <span>accepted {percent(metrics.resolutionAcceptanceRate)}</span>
        <span>amended before recording {percent(metrics.resolutionEditRate)}</span>
        <span>{metrics.searchesPerRun ?? '—'} searches per run</span>
        <span>{metrics.runsWithNoLiveSearch} runs with no live search</span>
      </p>
      <p className="admin-list__meta">
        <span>{money(metrics.totalCostUsd)} total</span>
        <span>
          {metrics.costPerInterpretationUsd === null
            ? '—'
            : money(metrics.costPerInterpretationUsd)}{' '}
          per interpretation
        </span>
        <span>
          {metrics.costPerResolutionUsd === null ? '—' : money(metrics.costPerResolutionUsd)} per
          resolution
        </span>
      </p>
    </section>
  )
}

function OptOutForm({ actions }: { actions: Actions }) {
  const createOptOutLink = useMutation(api.admin.createOptOutLink)
  const [issued, setIssued] = useState<{ handle: string; url: string; expiresAt: string } | null>(null)
  const key = 'optout'

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const handle = String(new FormData(form).get('handle') ?? '').trim()
    if (!handle) return
    void actions.run(
      key,
      async () => {
        const { url, expiresAt } = await createOptOutLink({ handle })
        setIssued({ handle, url, expiresAt })
        form.reset()
      },
      'Link created. Send it to them — it only works if they sign in as that account.',
    )
  }

  return (
    <section className="section">
      <h2>Opt-out requests</h2>
      <p className="u-small">
        Process a request received at the permanent contact address. This doesn&apos;t opt
        the account out directly — it issues a one-time link scoped to this handle. Send it to
        them; opting out only happens if they sign in as that exact account and follow it
        (identity verification a moderator can&apos;t reliably do over email).
      </p>
      {issued && (
        <p className="author-panel__done">
          Link for @{issued.handle} (expires {issued.expiresAt}):{' '}
          <span className="u-mono">{issued.url}</span>
        </p>
      )}
      <form className="author-panel__form" onSubmit={onSubmit}>
        <label className="field__label" htmlFor="optout-handle">
          Account handle
        </label>
        <input className="field__input" id="optout-handle" name="handle" required placeholder="handle" />
        <button type="submit" className="btn btn--secondary btn--small" disabled={actions.busy === key}>
          {actions.busy === key ? 'Creating…' : 'Create opt-out link'}
        </button>
      </form>
    </section>
  )
}

export default function AdminPage() {
  const cases = useQuery(api.admin.listCases)
  const myUserId = useQuery(api.admin.myUserId)
  const rerun = useMutation(api.admin.rerunDraft)
  const declineRedraft = useMutation(api.admin.declineRedraft)
  const withdraw = useMutation(api.admin.withdrawDraft)
  const restore = useMutation(api.admin.restoreCase)
  const restoreWithdrawn = useMutation(api.admin.restoreWithdrawn)
  const [busy, setBusy] = useState<string | null>(null)
  const [note, setNote] = useState<Note | null>(null)

  async function run(key: string, action: () => Promise<unknown>, done: string) {
    setBusy(key)
    setNote(null)
    try {
      await action()
      setNote({ kind: 'done', text: done })
    } catch (err) {
      setNote({ kind: 'error', text: errorMessage(err) })
    } finally {
      setBusy(null)
    }
  }

  const actions: Actions = { run, busy }

  if (cases === undefined) return <LoadingRecord />

  if (cases === null) {
    return (
      <div className="container">
        <div className="not-found">
          <p className="not-found__id">Moderators only</p>
          <h1>Review queue</h1>
          <p className="u-small not-found__detail">
            Sign in with a moderator account to continue.
          </p>
          {/* Shown to whoever is signed in and not a moderator, because that
              is exactly the person who needs it: the id is not on any profile
              and appears in no table until its owner has acted. Their own
              identity, and useless without access to the deployment. */}
          {myUserId && (
            <p className="u-small not-found__detail">
              Your Clerk user id is <code>{myUserId}</code>.
            </p>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="container">
      <header className="page-head">
        <h1>Review queue</h1>
        <p className="page-head__lede">
          Every case, including removed ones and the ones the panel found nothing in. Approvals,
          amendments, withdrawals, reruns, and resolution decisions are recorded in each case’s
          history.
        </p>
      </header>

      <ol className="admin-list">
        {cases.map((record) => (
          <li className="admin-list__row" key={record.caseId}>
            <div className="admin-list__main">
              <p className="admin-list__title">
                <Link href={`/cases/${record.caseId}`}>{record.title}</Link>
              </p>
              <p className="admin-list__meta">
                <span className="u-mono">{record.caseId}</span>
                <span>@{record.account}</span>
                <span>{record.closure ? 'closed' : record.confirmation}</span>
                <span>posted {record.sourceDate}</span>
                {record.deadline && <span>deadline {record.deadline}</span>}
                {record.reviewDate && <span>review due {record.reviewDate}</span>}
                {record.suppressed && (
                  <span>
                    removed from public view
                    {record.suppressedReason ? ` (${record.suppressedReason})` : ''}
                  </span>
                )}
                {record.awaitingAttribution && !record.suppressed && (
                  <span>not public — waiting on the author check</span>
                )}
                {record.restoreRequested && <span>restoration requested</span>}
                {record.draftMeta && (
                  <span>
                    published from {record.draftMeta.models.join(', ')} · reconciled by{' '}
                    {record.draftMeta.aggregatedBy}
                  </span>
                )}
              </p>
              <p className="admin-list__meta">
                <a href={record.sourceUrl} rel="noreferrer noopener nofollow" target="_blank">
                  source post
                </a>
              </p>
              {record.job && <PanelJobStatus job={record.job} />}

              {record.closure && (
                <p className="admin-list__context">
                  <strong>Closed {record.closure.date} — no recordable prediction.</strong>{' '}
                  {record.closure.basis} This basis is published on the case page. Rerunning the
                  panel reopens the case.
                </p>
              )}

              {record.strandedWording && (
                <p className="admin-list__context">
                  <strong>Withdrawn {record.strandedWording.date}, nothing left to publish.</strong>{' '}
                  {record.strandedWording.interpretation} — this wording is still in the record and
                  can be returned to the publish form without rerunning the panel.
                </p>
              )}

              {record.noPrediction && (
                <p className="admin-list__context">
                  <strong>Panel found no recordable prediction.</strong>{' '}
                  {record.noPrediction.explanation} (models: {record.noPrediction.models.join(', ')})
                </p>
              )}

              {record.draft && (
                <div className="admin-list__context">
                  <p>
                    <strong>
                      {/* A redraft over a published reading is a different
                          decision from a first publication: the case page is
                          not blank while this waits, so the moderator is
                          choosing whether to replace something readers can
                          already see. */}
                      {record.hasInterpretation
                        ? 'Proposed replacement — the published reading stays up until this is approved:'
                        : 'Proposed record — not public until approved:'}
                    </strong>{' '}
                    {record.draft.title}
                  </p>
                  <p>{record.draft.interpretation}</p>
                  <ul>
                    {record.draft.criteria.map((criterion, i) => (
                      <li key={i}>{criterion}</li>
                    ))}
                  </ul>
                  <p>
                    {record.draft.deadline && <>Deadline {record.draft.deadline} · </>}
                    {record.draft.wordingStrength && (
                      <>wording: {record.draft.wordingStrength.replace(/-/g, ' ')} · </>
                    )}
                    {/* A draft recovered from a withdrawal carries no model
                        attribution — the withdrawal erased it. Naming the gap
                        beats rendering a dangling "· reconciled by". */}
                    {record.draft.draftMeta.models.length === 0
                      ? 'model attribution not recorded — recovered from the case record'
                      : `${record.draft.draftMeta.models.join(', ')} · reconciled by ${record.draft.draftMeta.aggregatedBy}`}
                  </p>
                </div>
              )}

              {record.panel && <InterpretationPanel run={record.panel} />}
            </div>
            <div className="admin-list__actions">
              {/* A draft is a draft whether or not the case is published: a
                  rerun on a published case leaves its reading up, so keying
                  the form on `awaiting-review` would hide the form for
                  exactly the drafts that replace something. */}
              {record.draft && (
                <DraftForm record={{ ...record, draft: record.draft }} actions={actions} />
              )}
              {!record.hasInterpretation && !record.draft && !record.closure && (
                <NoPredictionForm
                  caseId={record.caseId}
                  proposed={record.noPrediction?.explanation}
                  actions={actions}
                />
              )}
              {/* The other answer to a rerun on a published case, and the
                  common one after a clarification-window reread: the redraft
                  says what the published reading already says. Without this
                  the only ways out are republishing text nobody wanted
                  changed and withdrawing a reading nobody found wrong. */}
              {record.hasInterpretation && (record.draft || record.noPrediction) && (
                <button
                  type="button"
                  className="btn btn--secondary btn--small"
                  disabled={actions.busy === `decline-${record.caseId}`}
                  onClick={() =>
                    actions.run(
                      `decline-${record.caseId}`,
                      () => declineRedraft({ caseId: record.caseId }),
                      `${record.caseId}: the published interpretation stands. The draft was discarded and the case history records the decision.`,
                    )
                  }
                >
                  Keep published reading
                </button>
              )}
              <button
                type="button"
                className="btn btn--secondary btn--small"
                // Only this control is locked while it works. A page-wide lock
                // made every other row look broken for the duration, and the
                // duration was invisible. A *failed* run leaves the job on the
                // row but must not lock the button — rerunning is the whole
                // response to a failure.
                disabled={actions.busy === `rerun-${record.caseId}` || inFlight(record.job)}
                onClick={() =>
                  actions.run(
                    `rerun-${record.caseId}`,
                    () => rerun({ caseId: record.caseId }),
                    `${record.caseId}: panel run started. Its progress line is on the row; a few minutes is normal.`,
                  )
                }
              >
                {inFlight(record.job)
                  ? 'Panel running…'
                  : record.closure
                    ? 'Rerun panel — reopens the case'
                    : 'Rerun panel'}
              </button>
              {record.strandedWording && (
                <button
                  type="button"
                  className="btn btn--secondary btn--small"
                  disabled={actions.busy === `restore-wording-${record.caseId}`}
                  onClick={() =>
                    actions.run(
                      `restore-wording-${record.caseId}`,
                      () => restoreWithdrawn({ caseId: record.caseId }),
                      `${record.caseId}: the withdrawn wording is back in the publish form for review.`,
                    )
                  }
                >
                  {actions.busy === `restore-wording-${record.caseId}`
                    ? 'Restoring…'
                    : 'Restore withdrawn wording'}
                </button>
              )}
              {/* Published cases only. Offering this on a draft nobody
                  published used to destroy the draft and leave the row with
                  nothing to publish from.

                  Named for what it does. It used to read "Withdraw from
                  public view", which is the sentence a moderator holding a
                  legal complaint would reach for — and it leaves the page up,
                  named and linked. "Take case down" is the button for that. */}
              {record.hasInterpretation && (
                <button
                  type="button"
                  className="btn btn--secondary btn--small"
                  disabled={actions.busy === `withdraw-${record.caseId}`}
                  onClick={() =>
                    actions.run(
                      `withdraw-${record.caseId}`,
                      () => withdraw({ caseId: record.caseId }),
                      `${record.caseId}: interpretation unpublished. The case page stays up showing the source link and status; the wording is back in the publish form.`,
                    )
                  }
                >
                  {actions.busy === `withdraw-${record.caseId}`
                    ? 'Unpublishing…'
                    : 'Unpublish interpretation'}
                </button>
              )}
              {!record.suppressed && <TakeDownForm caseId={record.caseId} actions={actions} />}
              {/* Neither reason is restorable, so neither offers the button:
                  compliance while the source is gone, and misattributed
                  because restoring would republish the wrong name. */}
              {record.suppressed &&
                record.suppressedReason !== 'compliance' &&
                record.suppressedReason !== 'misattributed' && (
                <button
                  type="button"
                  className="btn btn--secondary btn--small"
                  disabled={actions.busy === `restore-${record.caseId}`}
                  onClick={() =>
                    actions.run(
                      `restore-${record.caseId}`,
                      () => restore({ caseId: record.caseId }),
                      `${record.caseId}: restored to public view.`,
                    )
                  }
                >
                  {actions.busy === `restore-${record.caseId}` ? 'Restoring…' : 'Restore to public view'}
                </button>
              )}
            </div>
          </li>
        ))}
      </ol>

      <ResolutionQueue actions={actions} />
      <PanelMetrics />
      <OptOutForm actions={actions} />
      <StatusBar note={note} onDismiss={() => setNote(null)} />
    </div>
  )
}
