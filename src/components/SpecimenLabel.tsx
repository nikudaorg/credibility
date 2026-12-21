import Link from 'next/link'
import { WORDING_STRENGTH_LABEL, type Case } from '../data/types'
import { formatDate } from '../lib/format'
import { ConfirmationTag } from './ConfirmationTag'
import { StatusTag } from './StatusTag'

/**
 * A case rendered at wall-label scale: the record itself is the imagery.
 */
export function SpecimenLabel({ record }: { record: Case }) {
  return (
    <figure className="specimen">
      <Link href={`/cases/${record.caseId}`} className="specimen__panel">
        <div className="specimen__head">
          <span className="specimen__id">{record.caseId}</span>
          <ConfirmationTag state={record.confirmation} closed={Boolean(record.closure)} />
        </div>
        <p className="specimen__statement">{record.title}</p>
        <dl className="specimen__rows">
          <div className="specimen__row">
            <dt>Account</dt>
            <dd>@{record.account}</dd>
          </div>
          <div className="specimen__row">
            <dt>Statement</dt>
            <dd>{formatDate(record.sourceDate)}</dd>
          </div>
          {record.deadline && (
            <div className="specimen__row">
              <dt>Deadline</dt>
              <dd>{formatDate(record.deadline)}</dd>
            </div>
          )}
          {record.wordingStrength && (
            <div className="specimen__row">
              <dt>Wording</dt>
              <dd>{WORDING_STRENGTH_LABEL[record.wordingStrength]}</dd>
            </div>
          )}
          <div className="specimen__row">
            <dt>Status</dt>
            <dd>{record.resolution && <StatusTag state={record.resolution} />}</dd>
          </div>
        </dl>
      </Link>
      <figcaption className="specimen__caption">
        <span className="specimen__fig">Fig. 1</span>A published case record: one statement, one
        interpretation, criteria fixed in advance.
      </figcaption>
    </figure>
  )
}
