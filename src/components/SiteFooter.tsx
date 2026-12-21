import Link from 'next/link'
import { CONTACT_ADDRESS } from '../data/protocol'

export function SiteFooter() {
  return (
    <footer className="footer">
      <div className="container footer__inner">
        <div>
          <p className="footer__wordmark">Log this call</p>
          <p className="footer__tagline">
            An independent archive of checkable predictions — resolved under a
            disclosed protocol.
          </p>
        </div>
        <nav aria-label="Footer">
          <h2 className="footer__heading">Record</h2>
          <ul className="footer__list">
            <li>
              <Link href="/cases">All cases</Link>
            </li>
            <li>
              <Link href="/protocol">How it works</Link>
            </li>
            <li>
              <Link href="/submit">Log a call</Link>
            </li>
            <li>
              <Link href="/bot-opt-out">Opt out of X bot replies</Link>
            </li>
            <li>
              <Link href="/terms">Terms</Link>
            </li>
            <li>
              <Link href="/privacy">Privacy</Link>
            </li>
          </ul>
        </nav>
        <div>
          <h2 className="footer__heading">Contact</h2>
          <p className="footer__contact">
            Corrections, privacy requests, and anything else:{' '}
            <span className="u-mono">{CONTACT_ADDRESS}</span>
          </p>
        </div>
      </div>
      <div className="container footer__legal">
        <p>
          A case says whether one statement met criteria published in advance.
          It is not a judgment about anyone’s reliability or intent, and it may
          not be used for decisions about employment, credit, insurance,
          housing, education, immigration, licensing, policing, security
          clearance, or access to essential services.
        </p>
      </div>
    </footer>
  );
}
