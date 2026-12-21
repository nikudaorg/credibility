import type { Metadata } from 'next';
import { LogCallForm } from '../../components/LogCallForm';
import Link from 'next/link';
import { NoticePanel } from '../../components/NoticePanel';
import { XThreadExample } from '../../components/XThreadExample';
import { CONTACT_ADDRESS } from '@/data/protocol';

export const metadata: Metadata = {
  title: 'Log a call — Log this call'
};

export default function SubmitPage() {
  return (
    <div className="container">
      <header className="page-head">
        <h1>Log a call</h1>
        <p className="page-head__lede">
          See a public post that speaks to the future and is worth remembering?
          Tag the bot beneath it, or paste a link into the form.
        </p>
      </header>

      <div className="channels">
        <section className="channel" aria-labelledby="bot-heading">
          <h2 id="bot-heading">On X</h2>
          <p>
            Reply to the post you want on the record and tag{' '}
            <strong>@logthiscall</strong>:
          </p>
          <XThreadExample />
        </section>

        <section className="channel" aria-labelledby="form-heading">
          <h2 id="form-heading">On the web</h2>
          <LogCallForm />
        </section>
      </div>

      <div className="section">
        <NoticePanel label="What logging a call means">
          <></>
          <ol
            style={{
              gap: 'var(--space-md)',
              display: 'flex',
              flexDirection: 'column',
              margin: 'var(--space-md) 0'
            }}
          >
            <li>
              <p>
                Logging a call gives you no ownership over the resulting case
                page, and no right to have it corrected or removed later. The
                submission asks the record to look at it — nothing more.
              </p>
            </li>
            <li>
              <p>
                Posts rarely state a precise prediction outright. What they
                contain is talk about the future — and from it we infer the
                reading that a reasonable, ordinarily informed reader could take
                from the words at the time they were posted. We never claim we
                know what the author privately meant.
              </p>
            </li>
            <li>
              <p>
                The post's author has a right to confirm, reject, or comment on
                our interpretation of their claim — all in the open — but this
                does not affect whether the case is published. If you have legal
                reasons to request case takedown, please contact us at{' '}
                {CONTACT_ADDRESS}
              </p>
            </li>
          </ol>
          <p>
            See the <Link href="/protocol">protocol</Link> for more.
          </p>
        </NoticePanel>
      </div>
    </div>
  );
}
