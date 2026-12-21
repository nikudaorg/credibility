'use client'

import { useUser } from '@clerk/nextjs'
import { useMutation } from 'convex/react'
import { ConvexError } from 'convex/values'
import { useEffect, useState } from 'react'
import { api } from '../../convex/_generated/api'
import { CONTACT_ADDRESS } from '../data/protocol'
import type { AuthorComment, ConfirmationState } from '../data/types'
import { Modal } from './Modal'
import { SealMark } from './SealMark'

function errorMessage(err: unknown): string {
  return err instanceof ConvexError && typeof err.data === 'object' && err.data !== null
    ? String((err.data as { message?: string }).message ?? 'Something went wrong.')
    : 'Something went wrong. Try again.'
}

type Stance = 'unconfirmed' | 'confirmed' | 'disputed'

/**
 * Three positions, not three actions.
 *
 * `disputed` is labelled "Rejected" because that is what the author is doing;
 * the stored name is the record's word for the resulting state. Only
 * "Confirmed" carries the seal colour — it is the one position where the
 * author is vouching for something, which is exactly what that colour is
 * reserved for. Rejected is deliberately not red: a coloured alarm here would
 * turn the author's disagreement into the page's loudest element, which is the
 * call-out grammar this archive is built against.
 */
const STANCES: Array<{ value: Stance; label: string; sealed?: boolean }> = [
  { value: 'unconfirmed', label: 'Unconfirmed' },
  { value: 'confirmed', label: 'Confirmed', sealed: true },
  { value: 'disputed', label: 'Rejected' },
]

const STANCE_NOTE: Record<Stance, string> = {
  unconfirmed: 'You haven’t responded to this wording yet.',
  confirmed: 'You’ve adopted this wording as a fair reading of your statement.',
  disputed: 'Your disagreement is shown on this page. It doesn’t change the published interpretation.',
}

/**
 * What the author is about to save, held while the confirmation dialog is up.
 * Nothing reaches the server until they confirm; closing the dialog drops it.
 */
type PendingAction =
  | { kind: 'stance'; value: Stance }
  | { kind: 'comment'; text: string }

/** The dialog's first line: what, concretely, confirming will do. */
function pendingSummary(action: PendingAction, hasComment: boolean): string {
  if (action.kind === 'stance') {
    return action.value === 'confirmed'
      ? 'You’re setting your position to Confirmed.'
      : action.value === 'disputed'
        ? 'You’re setting your position to Rejected.'
        : 'You’re returning your position to Unconfirmed.'
  }
  return action.text.trim().length === 0
    ? 'You’re taking your official comment down.'
    : hasComment
      ? 'You’re revising your official comment.'
      : 'You’re publishing an official comment.'
}

function PencilIcon() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false" className="icon-btn__glyph">
      <path
        d="M11.2 2.3a1.6 1.6 0 0 1 2.3 2.3l-7.6 7.6-3 .7.7-3 7.6-7.6Z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinejoin="round"
      />
    </svg>
  )
}

/**
 * The author's controls, shown only when the signed-in X account matches the
 * case's account (the rules, "The author’s rights"). Every action is re-verified server-side.
 *
 * Deliberately settings rather than submissions: a standing position the
 * author can change at any time — there is no response window, and nothing
 * expires. But every save publishes something on the case page and appends to
 * the case's permanent history, where earlier versions stay readable, so each
 * save passes through one confirmation dialog first: a single step that says
 * plainly what saving does, then Confirm or Cancel. Disclosure, not friction —
 * it never repeats within the dialog or nags afterwards.
 */
export function AuthorPanel({
  caseId,
  account,
  confirmation,
  hasInterpretation,
  comment,
  participation,
}: {
  caseId: string
  account: string
  confirmation: ConfirmationState
  hasInterpretation: boolean
  comment?: AuthorComment
  participation: 'participating' | 'opted-out' | null
}) {
  const { user } = useUser()
  const setConfirmation = useMutation(api.authors.setConfirmation)
  const setComment = useMutation(api.comments.setAuthorComment)
  const optIn = useMutation(api.authors.optIn)

  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Held only until the server's value catches up, so the control answers the
  // click immediately instead of waiting a round trip to look selected.
  const [optimistic, setOptimistic] = useState<Stance | null>(null)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(comment?.text ?? '')
  // A save waiting on the confirmation dialog. Set by the controls, executed
  // only by the dialog's Confirm; Cancel or Escape just drops it.
  const [pendingAction, setPendingAction] = useState<PendingAction | null>(null)

  useEffect(() => {
    if (optimistic !== null && optimistic === confirmation) setOptimistic(null)
  }, [optimistic, confirmation])

  // X handles are case-insensitive; the server re-verifies every action.
  if (!user || user.username?.toLowerCase() !== account.toLowerCase()) return null

  const stance: Stance =
    optimistic ??
    (confirmation === 'confirmed' || confirmation === 'disputed' ? confirmation : 'unconfirmed')

  async function applyStance(next: Stance) {
    setOptimistic(next)
    setError(null)
    setPending(true)
    try {
      await setConfirmation({ caseId, state: next })
    } catch (err) {
      setOptimistic(null)
      setError(errorMessage(err))
    } finally {
      setPending(false)
    }
  }

  /** Empty text withdraws the comment, so save and delete are the same call. */
  async function applyComment(text: string) {
    setError(null)
    setPending(true)
    try {
      await setComment({ caseId, text })
      setDraft(text)
      setEditing(false)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setPending(false)
    }
  }

  /** The dialog's Confirm: close it, then run the save it was holding. */
  async function onConfirmPending() {
    if (!pendingAction) return
    const action = pendingAction
    setPendingAction(null)
    if (action.kind === 'stance') await applyStance(action.value)
    else await applyComment(action.text)
  }

  return (
    <section className="author-panel" aria-labelledby="author-panel-heading">
      <div className="author-panel__head">
        <h2 className="author-panel__heading" id="author-panel-heading">
          <SealMark />
          This is your case
        </h2>
      </div>

      {error && <p className="field__error">{error}</p>}

      {hasInterpretation && (
        <div className="author-panel__field">
          <span className="author-panel__label" id="stance-label">
            Your position
          </span>
          <div
            className="stance"
            role="radiogroup"
            aria-labelledby="stance-label"
          >
            {STANCES.map((option) => (
              <label
                className={`stance__option${option.sealed ? ' stance__option--sealed' : ''}`}
                key={option.value}
              >
                <input
                  className="stance__input"
                  type="radio"
                  name={`stance-${caseId}`}
                  value={option.value}
                  checked={stance === option.value}
                  disabled={pending}
                  onChange={() => {
                    setError(null)
                    setPendingAction({ kind: 'stance', value: option.value })
                  }}
                />
                <span className="stance__face">{option.label}</span>
              </label>
            ))}
          </div>
          <p className="author-panel__hint">{STANCE_NOTE[stance]}</p>
        </div>
      )}

      <div className="author-panel__field">
        <span className="author-panel__label" id="comment-label">
          Official comment
        </span>
        {editing ? (
          <div className="comment-edit">
            <textarea
              className="field__textarea comment-edit__input"
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              maxLength={2000}
              rows={4}
              aria-labelledby="comment-label"
              autoFocus
            />
            <div className="comment-edit__actions">
              <button
                type="button"
                className="btn btn--secondary btn--small"
                onClick={() => {
                  setError(null)
                  setPendingAction({ kind: 'comment', text: draft })
                }}
                disabled={pending || draft.trim() === (comment?.text ?? '')}
              >
                {pending ? 'Saving…' : draft.trim().length === 0 && comment ? 'Save — removes it' : 'Save'}
              </button>
              <button
                type="button"
                className="comment-edit__cancel"
                onClick={() => {
                  setDraft(comment?.text ?? '')
                  setEditing(false)
                }}
                disabled={pending}
              >
                Cancel
              </button>
              {comment && (
                <button
                  type="button"
                  className="comment-edit__delete"
                  onClick={() => {
                    setError(null)
                    setPendingAction({ kind: 'comment', text: '' })
                  }}
                  disabled={pending}
                >
                  Delete
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="comment-edit comment-edit--resting">
            {comment ? (
              <p className="comment-edit__text">{comment.text}</p>
            ) : (
              <p className="comment-edit__text comment-edit__text--empty">
                Write your comment...
              </p>
            )}
            <button
              type="button"
              className="icon-btn"
              onClick={() => {
                setDraft(comment?.text ?? '');
                setEditing(true);
              }}
              aria-label={
                comment
                  ? 'Edit your official comment'
                  : 'Write an official comment'
              }
            >
              <PencilIcon />
            </button>
          </div>
        )}
      </div>

      {/* One dialog for every kind of save. It states what publishing here
          means — permanent history, earlier versions kept, no removal on
          request — once, before the act, instead of littering the panel with
          warnings the author would learn to stop reading. */}
      <Modal
        open={pendingAction !== null}
        onClose={() => setPendingAction(null)}
        title="Before this is recorded"
      >
        {pendingAction && (
          <div className="author-panel__form">
            <p>{pendingSummary(pendingAction, Boolean(comment))}</p>
            <p className="field__hint">
              This will be published on the case page and added to the case
              history, which is permanent. If you change it later, that change
              is added too, and earlier versions remain readable there. The
              case history is not removed on request.
            </p>
            <div className="comment-edit__actions">
              <button
                type="button"
                className="btn btn--secondary btn--small"
                onClick={() => void onConfirmPending()}
                disabled={pending}
              >
                Confirm
              </button>
              <button
                type="button"
                className="comment-edit__cancel"
                onClick={() => setPendingAction(null)}
                disabled={pending}
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </Modal>

      <p className="author-panel__contact">
        {participation === 'opted-out' ? (
          <button
            type="button"
            className="btn btn--secondary btn--small"
            disabled={pending}
            onClick={() => void optIn({})}
          >
            Opt back in to the service
          </button>
        ) : (
          <>
            For questions or requests, contact us at{' '}
            <span className="u-mono">{CONTACT_ADDRESS}</span>.
          </>
        )}
      </p>
    </section>
  );
}
