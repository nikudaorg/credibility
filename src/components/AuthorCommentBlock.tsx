import type { AuthorComment } from '../data/types'
import { formatDate } from '../lib/format'
import { SealMark } from './SealMark'

function initials(name: string): string {
  return name
    .split(/\s+/)
    .map((part) => part.replace(/[^\p{L}]/gu, '').charAt(0))
    .filter(Boolean)
    .slice(0, 2)
    .join('')
    .toUpperCase()
}

/**
 * The author's official comment, rendered as a post replying to the case.
 * The seal is sanctioned here: the comment is an authenticated author action.
 */
export function AuthorCommentBlock({
  comment,
  caseId,
}: {
  comment: AuthorComment
  caseId: string
}) {
  return (
    <article className="author-post">
      <div className="author-post__avatar" aria-hidden="true">
        {initials(comment.author)}
      </div>
      <div className="author-post__main">
        <p className="author-post__byline">
          <span className="author-post__name">{comment.author}</span>
          <span className="author-post__handle">@{comment.handle}</span>
          <span aria-hidden="true">·</span>
          <time className="u-num" dateTime={comment.date}>
            {formatDate(comment.date)}
          </time>
        </p>
        <p className="author-post__context">
          Replying to <span className="u-mono">{caseId}</span>
        </p>
        <p className="author-post__body">{comment.text}</p>
        <p className="author-post__badge">
          <SealMark />
          Official author comment · identity authenticated
        </p>
      </div>
    </article>
  )
}
