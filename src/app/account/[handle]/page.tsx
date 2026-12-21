'use client'

import { useState } from 'react'
import { useParams } from 'next/navigation'
import { useUser } from '@clerk/nextjs'
import { useMutation, useQuery } from 'convex/react'
import { api } from '../../../../convex/_generated/api'
import { CaseRegister } from '../../../components/CaseRegister'
import { EmptyState } from '../../../components/EmptyState'
import { FilterTabs } from '../../../components/FilterTabs'
import { LoadingRecord } from '../../../components/LoadingRecord'
import { NotFoundView } from '../../../components/NotFoundView'
import { SealMark } from '../../../components/SealMark'
import type { ConfirmationState } from '../../../data/types'
import { formatDate } from '../../../lib/format'

type Filter = 'all' | ConfirmationState

/**
 * The opt-back-in surface, on the account's own page — deliberately an
 * explicit button while signed in as this exact account. Signing in by
 * itself never changes participation. This lives here (not only on case
 * pages) because an opted-out account may have every case suppressed and
 * so no case page to act from.
 */
function OwnerOptInPanel({ handle, participation }: { handle: string; participation: string }) {
  const { user } = useUser()
  const optIn = useMutation(api.authors.optIn)
  const [pending, setPending] = useState(false)
  const [done, setDone] = useState(false)
  const [error, setError] = useState<string | null>(null)

  if (!user || user.username?.toLowerCase() !== handle.toLowerCase()) return null
  if (participation !== 'opted-out') return null

  async function onOptIn() {
    setPending(true)
    setError(null)
    try {
      await optIn({})
      setDone(true)
    } catch {
      setError('Something went wrong. Try again.')
    } finally {
      setPending(false)
    }
  }

  return (
    <section className="author-panel" aria-labelledby="opt-in-heading">
      <h2 className="author-panel__heading" id="opt-in-heading">
        This is your account
      </h2>
      {done ? (
        <p className="author-panel__done">
          Opted back in. New cases can be opened again; previously removed cases stay out of
          public view until restoration passes review.
        </p>
      ) : (
        <>
          <p className="author-panel__note">
            This account is opted out of evaluation. You can opt back in here — it takes this
            explicit step, signed in as @{handle}; signing in alone never changes participation.
            Opting back in allows new cases again. Cases removed when you opted out are not
            restored automatically: restoration is reviewed first.
          </p>
          {error && <p className="field__error">{error}</p>}
          <button type="button" className="btn" disabled={pending} onClick={() => void onOptIn()}>
            Opt back in to evaluation
          </button>
        </>
      )}
    </section>
  )
}

export default function AccountPage() {
  const params = useParams<{ handle: string }>()
  const account = useQuery(api.accounts.get, { handle: params.handle })
  const records = useQuery(api.cases.forAccount, { handle: params.handle })
  const [filter, setFilter] = useState<Filter>('all')

  if (account === undefined || records === undefined) return <LoadingRecord />
  if (account === null) return <NotFoundView />

  const confirmedCount = records.filter((c) => c.confirmation === 'confirmed').length
  const firstCaseDate = records.reduce<string | null>(
    (earliest, record) =>
      earliest === null || record.sourceDate < earliest ? record.sourceDate : earliest,
    null,
  )
  const count = (state: ConfirmationState) =>
    records.filter((c) => c.confirmation === state).length
  const visible = filter === 'all' ? records : records.filter((c) => c.confirmation === filter)

  return (
    <div className="container">
      <header className="account-head">
        <div className="account-head__name">
          <h1>{account.name}</h1>
          {account.verified && (
            <span className="account-head__verified">
              <SealMark />
              Account verified
            </span>
          )}
        </div>
        <p className="account-head__meta">
          <span className="account-head__handle">@{account.handle}</span>
        </p>
        <p className="account-head__meta">
          <span>
            Participation: {account.participation === 'participating' ? 'participating' : 'opted out'}
          </span>
          {/* The real earliest case, read off the records. The account row
              used to carry a `firstCaseDate` that was actually the date the
              row happened to be created — by an opt-out or a compliance
              sweep — so it was never a first-case date at all. */}
          {firstCaseDate && <span className="u-num">First case {formatDate(firstCaseDate)}</span>}
          <span className="u-num">
            {records.length} {records.length === 1 ? 'case' : 'cases'} · {confirmedCount} author-adopted
          </span>
        </p>
        <p className="account-disclaimer">
          This page lists every published case for this account. No overall rating,
          ranking, or credibility conclusion is drawn from it — each case stands on its own stated
          criteria.
        </p>
      </header>

      <OwnerOptInPanel handle={account.handle} participation={account.participation} />

      <FilterTabs<Filter>
        ariaLabel="Filter cases by confirmation state"
        active={filter}
        onChange={setFilter}
        tabs={[
          { label: 'All', value: 'all', count: records.length },
          { label: 'Confirmed', value: 'confirmed', count: count('confirmed') },
          { label: 'Unconfirmed', value: 'unconfirmed', count: count('unconfirmed') },
          { label: 'Disputed', value: 'disputed', count: count('disputed') },
        ]}
      />

      {visible.length === 0 ? (
        <EmptyState title="No cases on record">
          <p>
            {records.length === 0
              ? 'There’s nothing published for this account right now.'
              : 'No case for this account is in this state.'}
          </p>
        </EmptyState>
      ) : (
        <CaseRegister cases={visible} />
      )}
    </div>
  )
}
