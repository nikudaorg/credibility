import Link from 'next/link'
import type { Case } from '../data/types'
import { formatDate } from '../lib/format'
import { ConfirmationTag } from './ConfirmationTag'
import { StatusTag } from './StatusTag'

function RowMeta({ record }: { record: Case }) {
  return (
    <p className="register__meta">
      <span>@{record.account}</span>
      <span className="u-num">Statement {formatDate(record.sourceDate)}</span>
      {record.resolution && record.resolutionDate ? (
        <span className="u-num">Resolved {formatDate(record.resolutionDate)}</span>
      ) : record.deadline ? (
        <span className="u-num">Due {formatDate(record.deadline)}</span>
      ) : (
        <span className="u-num">Submitted {formatDate(record.submittedAt)}</span>
      )}
    </p>
  )
}

export function CaseRegister({ cases }: { cases: Case[] }) {
  return (
    <ol className="register">
      {cases.map((record) => (
        <li className="register__row" key={record.caseId}>
          <Link href={`/cases/${record.caseId}`} className="register__link">
            <span className="register__id">{record.caseId}</span>
            <span className="register__main">
              <span className="register__title">{record.title}</span>
              <RowMeta record={record} />
            </span>
            <span className="register__tags">
              {record.resolution && <StatusTag state={record.resolution} />}
              <ConfirmationTag state={record.confirmation} closed={Boolean(record.closure)} />
            </span>
          </Link>
        </li>
      ))}
    </ol>
  )
}
