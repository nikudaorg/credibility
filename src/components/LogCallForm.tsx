'use client'

import { Show, SignInButton } from '@clerk/nextjs'
import { useMutation } from 'convex/react'
import { ConvexError } from 'convex/values'
import { usePathname, useRouter } from 'next/navigation'
import { useEffect, useState, type FormEvent } from 'react'
import { api } from '../../convex/_generated/api'
import { NoticePanel } from './NoticePanel'

/**
 * Signing in with X is a full round trip off-site, so this form unmounts and
 * whatever was typed is gone by the time the user lands back here. The link
 * rides along in sessionStorage — one tab, dropped once the call is logged.
 * Restoring it is deliberately all it does: signing in returns you to a filled
 * form, not to a call already logged. The submit stays the user's to make.
 */
const DRAFT_KEY = 'log-call-draft'

function readDraft(): string {
  const raw = sessionStorage.getItem(DRAFT_KEY)
  if (raw === null) return ''
  try {
    const parsed: unknown = JSON.parse(raw)
    if (typeof parsed === 'string') return parsed
    // Older drafts were an object with the since-removed context field.
    if (typeof parsed === 'object' && parsed !== null) {
      const { sourceUrl } = parsed as { sourceUrl?: unknown }
      return typeof sourceUrl === 'string' ? sourceUrl : ''
    }
    return ''
  } catch {
    return ''
  }
}

export function LogCallForm() {
  const router = useRouter()
  const pathname = usePathname()
  const logCall = useMutation(api.submissions.logCall)
  const [draft, setDraft] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [logged, setLogged] = useState<string | null>(null)

  // After hydration, so the first client render still matches the empty
  // form the server sent.
  useEffect(() => setDraft(readDraft()), [])

  function edit(sourceUrl: string) {
    setDraft(sourceUrl)
    sessionStorage.setItem(DRAFT_KEY, JSON.stringify(sourceUrl))
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const sourceUrl = draft.trim()
    if (!sourceUrl) {
      setError('Add a link to the post you want on the record.')
      return
    }
    setPending(true)
    setError(null)
    try {
      const { caseId, visible } = await logCall({ sourceUrl })
      sessionStorage.removeItem(DRAFT_KEY)
      // A case opened from a typed link is not public until we have checked
      // that the account in it wrote the post, so there is nowhere to send
      // the submitter yet.
      if (visible) router.push(`/cases/${caseId}`)
      else setLogged(caseId)
    } catch (err) {
      setError(
        err instanceof ConvexError && typeof err.data === 'object' && err.data !== null
          ? String((err.data as { message?: string }).message ?? 'Something went wrong.')
          : 'Something went wrong. Try again.',
      )
      setPending(false)
    }
  }

  if (logged !== null) {
    return (
      <NoticePanel label={`Logged · ${logged}`}>
        <p>
          We check that the account in the link wrote the post before the case
          page goes up. Nothing is published until a moderator has reviewed it.
        </p>
      </NoticePanel>
    )
  }

  return (
    <form className="submit-form" onSubmit={onSubmit}>
      <div className={error ? 'field field--error' : 'field'}>
        <label className="field__label" htmlFor="source-url">
          Link to the post
        </label>
        <p className="field__hint" id="source-url-hint">
          A link to the public post containing the statement.
        </p>
        <input
          className="field__input"
          id="source-url"
          name="source-url"
          type="url"
          inputMode="url"
          required
          placeholder="https://x.com/account/status/…"
          aria-describedby="source-url-hint"
          value={draft}
          onChange={(event) => edit(event.target.value)}
        />
        {error && <p className="field__error">{error}</p>}
      </div>
      <Show
        when="signed-in"
        fallback={
          /* Sign-in is X-only: the sole strategy enabled on the Clerk instance.
             A first-time signer is routed through sign-up, so both paths need
             pinning back to this page. */
          <SignInButton
            mode="modal"
            forceRedirectUrl={pathname}
            signUpForceRedirectUrl={pathname}
          >
            <button type="button" className="btn">
              Sign in with X to log this call
            </button>
          </SignInButton>
        }
      >
        <button type="submit" className="btn" disabled={pending}>
          {pending ? 'Logging…' : 'Log this call'}
        </button>
      </Show>
    </form>
  );
}
