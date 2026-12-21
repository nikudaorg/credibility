import type { Metadata } from 'next'
import { LegalDocument } from '../../components/LegalDocument'
import { termsSections, termsUpdated } from '../../data/legal'

export const metadata: Metadata = {
  title: 'Terms — Log this call',
}

export default function TermsPage() {
  return (
    <LegalDocument
      title="Terms"
      lede="What this site does, what a case means, and what you can do with it."
      updated={termsUpdated}
      sections={termsSections}
    />
  )
}
