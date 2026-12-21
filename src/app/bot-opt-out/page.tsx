'use client'

import { Show, SignInButton, useUser } from '@clerk/nextjs'
import { useMutation, useQuery } from 'convex/react'
import { ConvexError } from 'convex/values'
import { useState } from 'react'
import { api } from '../../../convex/_generated/api'
import { LoadingRecord } from '../../components/LoadingRecord'
import { NoticePanel } from '../../components/NoticePanel'
import Link from 'next/link';

function errorMessage(err: unknown): string {
  return err instanceof ConvexError && typeof err.data === 'object' && err.data !== null
    ? String((err.data as { message?: string }).message ?? 'Something went wrong.')
    : 'Something went wrong. Try again.'
}

/**
 * X's platform rules for automated accounts require this: a way for
 * anyone to opt out of receiving automated replies/mentions from the bot.
 * Entirely separate from opting an account out of evaluation (/opt-out) —
 * self-service, universal, no case or moderator involved.
 */
export default function BotOptOutPage() {
  const status = useQuery(api.botOptOut.getStatus)
  const optOut = useMutation(api.botOptOut.optOut)
  const optIn = useMutation(api.botOptOut.optIn)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const { user } = useUser()

  async function run(action: () => Promise<unknown>) {
    setPending(true)
    setError(null)
    try {
      await action()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setPending(false)
    }
  }

  return (
    <div className="container">
      <header className="page-head">
        <h1>Opt out of bot replies</h1>
        <p className="page-head__lede">
          This is separate from opting an account out of evaluation — it only
          controls whether our X bot, @LogThisCall, will ever reply to you
          directly.
        </p>
      </header>

      <NoticePanel label="What this does">
        <p>
          If you opt out, @LogThisCall will not reply to you again — including
          if you tag it directly afterward. It won’t log a call on your behalf
          and won’t send you any automated reply of any kind. This has nothing
          to do with whether cases exist about your own posts; if that’s what
          you want, talk to us at{' '}
          <Link href="mailto:contact@example.com">contact@example.com</Link>
          .
        </p>
      </NoticePanel>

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
        {status === undefined ? (
          <LoadingRecord />
        ) : (
          <div className="section">
            {error && <p className="field__error">{error}</p>}
            {user?.username && (
              <p className="u-small">
                Signed in as @{user.username}. Currently{' '}
                {status === 'opted-out' ? 'opted out of' : 'able to receive'}{' '}
                bot replies.
              </p>
            )}
            {status === 'opted-out' ? (
              <button
                type="button"
                className="btn"
                disabled={pending}
                onClick={() => run(() => optIn({}))}
              >
                {pending ? 'Working…' : 'Opt back in to bot replies'}
              </button>
            ) : (
              <button
                type="button"
                className="btn btn--secondary"
                disabled={pending}
                onClick={() => run(() => optOut({}))}
              >
                {pending ? 'Working…' : 'Opt out of bot replies'}
              </button>
            )}
          </div>
        )}
      </Show>
    </div>
  );
}
