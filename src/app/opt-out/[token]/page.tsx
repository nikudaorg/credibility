'use client'

import { Show, SignInButton, useUser } from '@clerk/nextjs'
import { useMutation, useQuery } from 'convex/react'
import { ConvexError } from 'convex/values'
import { useParams } from 'next/navigation'
import { useState } from 'react'
import { api } from '../../../../convex/_generated/api'
import { LoadingRecord } from '../../../components/LoadingRecord'
import { NotFoundView } from '../../../components/NotFoundView'
import { NoticePanel } from '../../../components/NoticePanel'

function errorMessage(err: unknown): string {
  return err instanceof ConvexError && typeof err.data === 'object' && err.data !== null
    ? String((err.data as { message?: string }).message ?? 'Something went wrong.')
    : 'Something went wrong. Try again.'
}

/**
 * The only way an account actually opts out (the rules, "The author’s rights"): a moderator
 * issues this link for one handle, and it only works if the person who
 * follows it signs in as that exact X account. We verify that directly —
 * the link alone isn't enough.
 */
export default function OptOutPage() {
  const params = useParams<{ token: string }>()
  const link = useQuery(api.authors.getOptOutLink, { token: params.token })
  const { user } = useUser()
  const completeOptOut = useMutation(api.authors.completeOptOut)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(false)

  if (link === undefined) return <LoadingRecord />
  if (link === null) return <NotFoundView />

  async function onConfirm() {
    setPending(true)
    setError(null)
    try {
      await completeOptOut({ token: params.token })
      setDone(true)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setPending(false)
    }
  }

  const alreadyDone = done || link.status === 'used'

  return (
    <div className="container">
      <header className="page-head">
        <h1>Opt out @{link.handle}</h1>
      </header>

      {alreadyDone ? (
        <NoticePanel label="Opted out">
          <p>
            @{link.handle} is opted out of the service. No new cases will be opened for it, and
            cases it hasn’t confirmed have been removed from public view. Cases it has confirmed
            stay up, under the terms accepted at confirmation.
          </p>
        </NoticePanel>
      ) : link.status === 'expired' ? (
        <NoticePanel label="Link expired">
          <p>
            This link is no longer valid. Write to our permanent contact address to request a new
            one.
          </p>
        </NoticePanel>
      ) : (
        <>
          <NoticePanel label="Before you continue">
            <p>
              This opts @{link.handle} out of the service: no new cases will be opened for it, and
              cases it hasn’t confirmed will be removed from public view. This only works if you
              sign in as @{link.handle} — we verify that directly, we don’t just trust the link.
            </p>
          </NoticePanel>

          {error && <p className="field__error">{error}</p>}

          <Show
            when="signed-in"
            fallback={
              <SignInButton mode="modal">
                <button type="button" className="btn">
                  Sign in with X to continue
                </button>
              </SignInButton>
            }
          >
            {user?.username?.toLowerCase() === link.handle.toLowerCase() ? (
              <button type="button" className="btn" disabled={pending} onClick={onConfirm}>
                {pending ? 'Opting out…' : `Opt out @${link.handle}`}
              </button>
            ) : (
              <p className="field__error">
                This link is for @{link.handle}. You’re signed in as{' '}
                {user?.username ? `@${user.username}` : 'a different account'} — switch accounts to
                continue.
              </p>
            )}
          </Show>
        </>
      )}
    </div>
  )
}
