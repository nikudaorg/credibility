import Link from 'next/link'

export function NotFoundView() {
  return (
    <div className="container">
      <div className="not-found">
        <p className="not-found__id">HTTP 404</p>
        <h1>No record at this address</h1>
        <p className="u-small not-found__detail">
          The page you’re looking for doesn’t exist, or isn’t published in the archive.
        </p>
        <Link href="/cases" className="btn btn--secondary">
          Browse the case register
        </Link>
      </div>
    </div>
  )
}
