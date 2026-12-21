import type { Metadata } from 'next'
import { LegalDocument } from '../../components/LegalDocument'
import { privacySections, privacyUpdated } from '../../data/legal'

export const metadata: Metadata = {
  title: 'Privacy — Log this call',
}

export default function PrivacyPage() {
  return (
    <LegalDocument
      title="Privacy"
      lede="What we hold about people, why, and how to ask us to change it."
      updated={privacyUpdated}
      sections={privacySections}
    />
  )
}
