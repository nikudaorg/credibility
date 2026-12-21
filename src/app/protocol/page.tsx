import type { Metadata } from 'next'
import { CURRENT_PROTOCOL, protocolSections, protocolVersions } from '../../data/protocol'
import { formatDate } from '../../lib/format'

export const metadata: Metadata = {
  title: 'How it works — Log this call',
}

export default function ProtocolPage() {
  return (
    <div className="container container--doc">
      <header className="page-head">
        <h1>How it works</h1>
        <p className="page-head__lede">
          The rules the record runs on — version {CURRENT_PROTOCOL.version.replace(/^v/, '')}.
          Changes are published as new versions, never as silent edits.
        </p>
      </header>

      <div className="rules">
        {protocolSections.map((section) => (
          <section
            key={section.number}
            className="rules__section"
            aria-labelledby={`rule-${section.number}`}
          >
            <h2 className="rules__heading" id={`rule-${section.number}`}>
              <span className="rules__num u-num" aria-hidden="true">
                §{section.number}
              </span>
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

      <section className="section" aria-labelledby="versions-heading">
        <div className="section__heading">
          <h2 id="versions-heading">Versions</h2>
        </div>
        <ul className="version-list">
          {protocolVersions.map((version) => (
            <li className="version-list__item" key={version.version}>
              <span className="version-list__version">
                {version.version}
                {version.current && (
                  <span className="version-list__current"> · current</span>
                )}
              </span>
              <span className="version-list__date">
                {formatDate(version.published)}
              </span>
              <span className="version-list__note">{version.changes}</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
