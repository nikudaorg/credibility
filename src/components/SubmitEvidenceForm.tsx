'use client'

import { useUser } from '@clerk/nextjs'
import { useMutation } from 'convex/react'
import { ConvexError } from 'convex/values'
import { useState, type FormEvent } from 'react'
import { api } from '../../convex/_generated/api'
import { Modal } from './Modal'

function errorMessage(err: unknown): string {
  return err instanceof ConvexError && typeof err.data === 'object' && err.data !== null
    ? String((err.data as { message?: string }).message ?? 'Something went wrong.')
    : 'Something went wrong. Try again.'
}

/**
 * Stage 1 of the resolution procedure (the rules, "How a case resolves"): open to any signed-in
 * user, not just the author. Submitting starts the pipeline — nothing here
 * is published or changes the case until a moderator decides.
 */
export function SubmitEvidenceForm({ caseId }: { caseId: string }) {
  const { isSignedIn } = useUser()
  const submit = useMutation(api.resolutions.submitEvidence)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(false)
  const [open, setOpen] = useState(false)

  if (!isSignedIn) return null

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const proposedResolution = String(data.get('resolution') ?? '') as
      | 'criteria-met'
      | 'criteria-not-met'
      | 'inconclusive'
    const evidenceUrls = String(data.get('evidence') ?? '')
      .split('\n')
      .map((u) => u.trim())
      .filter(Boolean)
    const explanation = String(data.get('explanation') ?? '').trim()
    setPending(true)
    setError(null)
    try {
      await submit({ caseId, proposedResolution, evidenceUrls, explanation })
      setDone(true)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setPending(false)
    }
  }

  if (done) return <p className="author-panel__done">Proposal submitted for review.</p>

  return (
    <>
      <button type="button" className="btn btn--secondary" onClick={() => setOpen(true)}>
        Propose a resolution
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title="Propose a resolution">
      <form className="author-panel__form" onSubmit={onSubmit}>
        <p className="field__hint">
          Nothing you submit is published automatically. A cheap model screens
          it, an independent panel researches it, and a moderator decides.
        </p>
        {error && <p className="field__error">{error}</p>}
        <label className="field__label" htmlFor="resolution">
          Proposed resolution
        </label>
        <select
          className="field__input"
          id="resolution"
          name="resolution"
          required
          defaultValue=""
        >
          <option value="" disabled>
            Choose one
          </option>
          <option value="criteria-met">Criteria met</option>
          <option value="criteria-not-met">Criteria not met</option>
          <option value="inconclusive">Inconclusive</option>
        </select>
        <label className="field__label" htmlFor="evidence">
          Evidence links (one per line)
        </label>
        <textarea
          className="field__textarea"
          id="evidence"
          name="evidence"
          required
          aria-label="Evidence URLs"
        />
        <label className="field__label" htmlFor="explanation">
          Explanation
        </label>
        <textarea
          className="field__textarea"
          id="explanation"
          name="explanation"
          required
          maxLength={2000}
          aria-label="Explanation"
        />
        <button type="submit" className="btn btn--secondary" disabled={pending}>
          {pending ? 'Submitting…' : 'Submit for review'}
        </button>
      </form>
      </Modal>
    </>
  );
}
