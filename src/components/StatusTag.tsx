import type { ResolutionState } from '../data/types'

const LABELS: Record<ResolutionState, string> = {
  unresolved: 'Unresolved',
  'criteria-met': 'Criteria met',
  'criteria-not-met': 'Criteria not met',
  inconclusive: 'Inconclusive',
}

const CLASSES: Record<ResolutionState, string> = {
  unresolved: 'tag',
  'criteria-met': 'tag tag--met',
  'criteria-not-met': 'tag tag--not-met',
  inconclusive: 'tag tag--muted',
}

export function StatusTag({ state }: { state: ResolutionState }) {
  return <span className={CLASSES[state]}>{LABELS[state]}</span>
}
