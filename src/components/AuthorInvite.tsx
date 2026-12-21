'use client'

import { Show, SignInButton } from '@clerk/nextjs'
import { usePathname } from 'next/navigation'

/**
 * One line addressed to an author who has not answered — shown only where
 * there is genuinely nothing from them: no position taken, no comment left.
 *
 * Signed-out readers only. `Show` renders nothing while Clerk is loading, so
 * the author never sees "sign in" flash before their own panel arrives, and a
 * reader signed in as someone else is told nothing — they cannot act on this
 * case, and "sign in" is not advice for a person already signed in.
 *
 * It sits at the foot with the page's other addresses rather than beside the
 * record. The case stands on the protocol whether or not its author answers,
 * and a sign-in call placed up in the frame would read as pressure to.
 */
export function AuthorInvite({ account }: { account: string }) {
  const pathname = usePathname()
  return (
    <Show when="signed-out">
      <p className="author-invite">
        Are you <span className="author-invite__handle">@{account}</span>?{' '}
        <SignInButton
          mode="modal"
          forceRedirectUrl={pathname}
          signUpForceRedirectUrl={pathname}
        >
          <button type="button" className="author-invite__signin">
            Sign in
          </button>
        </SignInButton>{' '}
        to confirm, reject or leave a comment.
      </p>
    </Show>
  )
}
