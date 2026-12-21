import type { Metadata } from 'next'
import type { ReactNode } from 'react'
import { cache } from 'react'
import { notFound } from 'next/navigation'
import { fetchQuery } from 'convex/nextjs'
import { api } from '../../../../convex/_generated/api'
import { accountRobots } from '../../../lib/indexing'

/**
 * As on a case: a record, `null` for no such account, `undefined` when the
 * backend could not be reached. Only `null` is a 404 — an outage must not
 * retire every account URL on the site. See ../../cases/[id]/layout.tsx.
 */
const loadAccount = cache(async (handle: string) => {
  try {
    return await fetchQuery(api.accounts.get, { handle })
  } catch {
    return undefined
  }
})

const loadCases = cache(async (handle: string) => {
  try {
    return await fetchQuery(api.cases.forAccount, { handle })
  } catch {
    return undefined
  }
})

/**
 * Whether this account may be found by searching the name it is addressed by.
 *
 * On a layout because the page below is a client component and cannot export
 * metadata, and because the answer depends on the account's cases rather than
 * on anything the page renders.
 */
export async function generateMetadata({
  params,
}: {
  params: Promise<{ handle: string }>
}): Promise<Metadata> {
  const { handle } = await params
  return { robots: accountRobots(await loadCases(handle)) }
}

/** A 404 with a status, not a 200 that says 404 — the crawler reads the status. */
export default async function AccountLayout({
  children,
  params,
}: {
  children: ReactNode
  params: Promise<{ handle: string }>
}) {
  const { handle } = await params
  if ((await loadAccount(handle)) === null) notFound()
  return children
}
