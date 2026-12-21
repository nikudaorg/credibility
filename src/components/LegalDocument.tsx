import type { LegalSection } from '../data/legal'
import { formatDate } from '../lib/format'

/** Shared layout for the terms and privacy pages. */
export function LegalDocument({
  title,
  lede,
  updated,
  sections,
}: {
  title: string
  lede: string
  updated: string
  sections: LegalSection[]
}) {
  const id = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-')
  return (
    <div className="container container--doc">
      <header className="page-head">
        <h1>{title}</h1>
        <p className="page-head__lede">{lede}</p>
        <p className="u-small">Last changed {formatDate(updated)}.</p>
      </header>

      <div className="rules">
        {sections.map((section) => (
          <section
            key={section.name}
            className="rules__section"
            aria-labelledby={id(section.name)}
          >
            <h2 className="rules__heading" id={id(section.name)}>
              {section.name}
            </h2>
            {section.body.map((paragraph, index) => (
              <p className="rules__body" key={index}>
                {paragraph}
              </p>
            ))}
          </section>
        ))}
      </div>
    </div>
  )
}
