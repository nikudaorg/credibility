'use client'

import { useState } from 'react'
import { useQuery } from 'convex/react'
import { api } from '../../../convex/_generated/api'
import { CaseRegister } from '../../components/CaseRegister'
import { EmptyState } from '../../components/EmptyState'
import { FilterTabs } from '../../components/FilterTabs'
import { LoadingRecord } from '../../components/LoadingRecord'
import type { ResolutionState } from '../../data/types'

type Filter = 'all' | ResolutionState

export default function CasesPage() {
  const cases = useQuery(api.cases.list)
  const [filter, setFilter] = useState<Filter>('all')
  if (cases === undefined) return <LoadingRecord />

  const visible = filter === 'all' ? cases : cases.filter((c) => c.resolution === filter)
  const count = (state: ResolutionState) => cases.filter((c) => c.resolution === state).length

  return (
    <div className="container">
      <header className="page-head">
        <h1>Cases</h1>
        <p className="page-head__lede">
          Every case currently published. Interpretations the author has confirmed and ones they
          haven’t are always labeled, and outcomes describe only each case’s published criteria.
        </p>
      </header>
      <FilterTabs<Filter>
        ariaLabel="Filter cases by resolution"
        active={filter}
        onChange={setFilter}
        tabs={[
          { label: 'All', value: 'all', count: cases.length },
          { label: 'Unresolved', value: 'unresolved', count: count('unresolved') },
          { label: 'Criteria met', value: 'criteria-met', count: count('criteria-met') },
          { label: 'Criteria not met', value: 'criteria-not-met', count: count('criteria-not-met') },
          { label: 'Inconclusive', value: 'inconclusive', count: count('inconclusive') },
        ]}
      />
      {visible.length === 0 ? (
        <EmptyState title="No cases match this filter">
          <p>Nothing published currently resolves this way.</p>
        </EmptyState>
      ) : (
        <CaseRegister cases={visible} />
      )}
    </div>
  )
}
