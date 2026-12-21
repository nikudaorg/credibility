import type { ConfirmationState } from '../data/types'
import { SealMark } from './SealMark'

/**
 * Confirmed carries the seal: it rests on an authenticated author action.
 * Everything else, including disputed, stays neutral — a rejection is
 * recorded and shown, but it isn't itself an adverse or a certifying mark.
 *
 * `closed` overrides the state rather than sitting alongside it. A closed case
 * is one where review found nothing to record, so it stays stored as
 * 'awaiting-review' and would otherwise read "Under review" forever — which is
 * the one thing it is definitely not.
 */
export function ConfirmationTag({
  state,
  closed,
}: {
  state: ConfirmationState
  closed?: boolean
}) {
  if (closed) return <span className="tag tag--muted">Closed</span>
  switch (state) {
    case 'confirmed':
      return (
        <span className="tag tag--sealed">
          <SealMark />
          Confirmed
        </span>
      )
    case 'unconfirmed':
      return <span className="tag">Unconfirmed</span>
    case 'disputed':
      return <span className="tag">Disputed</span>
    case 'awaiting-review':
      return <span className="tag tag--muted">Under review</span>
  }
}
