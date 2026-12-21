'use client'

import Link from 'next/link'
import { useParams } from 'next/navigation'
import { useQuery } from 'convex/react'
import { api } from '../../../../../convex/_generated/api'
import { LoadingRecord } from '../../../../components/LoadingRecord'
import { NotFoundView } from '../../../../components/NotFoundView'
import { NoticePanel } from '../../../../components/NoticePanel'
import { formatDate } from '../../../../lib/format'

/**
 * The program a case's model runs executed — not a transcript of them.
 *
 * Every call in order, with the instructions each was given, the schema each
 * answer had to satisfy, and the tools each held. Everything that varies from
 * case to case appears as a declared parameter rather than its value, so what
 * is published is the method and never an answer, a submitter's unreviewed
 * material, or a third party's post text.
 */

const ROLE_LABEL: Record<string, string> = {
  researcher: 'Researcher',
  synthesizer: 'Synthesizer',
  triage: 'Screening',
}

const RUN_LABEL: Record<string, string> = {
  interpretation: 'Drafting the interpretation',
  resolution: 'Assessing the resolution',
}

const STATUS_NOTE: Record<string, string> = {
  ran: 'Ran',
  skipped: 'Not run',
  failed: 'Failed',
}

interface Step {
  order: number
  label: string
  role: string
  model: string
  parameters: Array<{ name: string; description: string }>
  systemPrompt: string
  userPrompt: string
  outputSchema: string
  tools: string[]
  status: string
  note?: string
}

function CallGraph({ steps }: { steps: Step[] }) {
  return (
    <ol className="callgraph">
      {steps.map((step) => (
        <li className="callgraph__step" key={step.order} data-status={step.status}>
          <span className="callgraph__label">{step.label}</span>
          <span className="callgraph__model u-mono">{step.model}</span>
          <span className="callgraph__status">{STATUS_NOTE[step.status] ?? step.status}</span>
        </li>
      ))}
    </ol>
  )
}

function StepDetail({ step }: { step: Step }) {
  return (
    <details className="procedure-step">
      <summary>
        <span className="procedure-step__order u-mono">{step.order}</span>
        <span className="procedure-step__name">
          {step.label} · {ROLE_LABEL[step.role] ?? step.role}
        </span>
        <span className="procedure-step__model u-mono">{step.model}</span>
      </summary>
      <div className="procedure-step__body">
        <dl className="procedure-step__meta">
          <div>
            <dt>Status</dt>
            <dd>
              {STATUS_NOTE[step.status] ?? step.status}
              {step.note ? ` — ${step.note}` : ''}
            </dd>
          </div>
          <div>
            <dt>Tools</dt>
            <dd className="u-mono">
              {step.tools.length > 0 ? step.tools.join(', ') : 'none — no live search on this call'}
            </dd>
          </div>
        </dl>

        <h4 className="procedure-step__heading">System prompt</h4>
        <pre className="procedure-step__text">{step.systemPrompt}</pre>

        <h4 className="procedure-step__heading">User message</h4>
        <pre className="procedure-step__text">{step.userPrompt}</pre>

        <h4 className="procedure-step__heading">Parameters</h4>
        <dl className="procedure-step__params">
          {step.parameters.map((parameter) => (
            <div key={parameter.name}>
              <dt className="u-mono">{`{{${parameter.name}}}`}</dt>
              <dd>{parameter.description}</dd>
            </div>
          ))}
        </dl>

        <h4 className="procedure-step__heading">Enforced output schema</h4>
        <pre className="procedure-step__text procedure-step__text--code">{step.outputSchema}</pre>
      </div>
    </details>
  )
}

export default function ProcedurePage() {
  const params = useParams<{ id: string }>()
  const record = useQuery(api.procedure.forCase, { caseId: params.id })

  if (record === undefined) return <LoadingRecord />
  if (record === null) return <NotFoundView />

  return (
    <article className="container container--doc">
      <header className="case-head">
        <Link href={`/cases/${record.caseId}`} className="case-head__back">
          ← Back to the case
        </Link>
        <div className="case-head__tags">
          <span className="case-head__id">{record.caseId}</span>
        </div>
        <h1>The program behind this case</h1>
        <p className="case-head__source">
          <span>{record.title}</span>
        </p>
      </header>

      <div className="case-body">
        <p className="u-small">
          The program this case&rsquo;s model runs executed: every call in the
          order it was made, the instructions each one was given, the schema its
          answer had to satisfy, and the search tools it held. Everything that
          varies from case to case is left as a declared parameter rather than
          filled in — the models&rsquo; answers among them, since a draft reaches
          this site only through a person&rsquo;s approval, and the case page
          records which parts of it that person changed. See the{' '}
          <Link href="/protocol">protocol</Link>.
        </p>

        {!record.published && (
          <NoticePanel label="Not published yet">
            <p>
              This case is still under review. The program behind it publishes
              when the case does.
            </p>
          </NoticePanel>
        )}

        {record.published && record.runs.length === 0 && (
          <NoticePanel label="Nothing recorded">
            <p>
              This case was decided before the program was recorded, so there
              is no call graph to publish for it. Cases opened since carry one.
            </p>
          </NoticePanel>
        )}

        {record.runs.map((run, index) => (
          <section
            className="case-section"
            key={`${run.kind}-${run.ranAt}-${index}`}
            aria-labelledby={`run-${index}`}
          >
            <h2 id={`run-${index}`}>{RUN_LABEL[run.kind] ?? run.kind}</h2>
            <p className="u-small u-num">Run {formatDate(run.ranAt)}</p>
            <CallGraph steps={run.steps} />
            {run.steps.map((step) => (
              <StepDetail step={step} key={step.order} />
            ))}
          </section>
        ))}
      </div>
    </article>
  )
}
