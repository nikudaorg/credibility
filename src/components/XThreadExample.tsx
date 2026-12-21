function BotGlyph() {
  return (
    <svg
      viewBox="262.5 250.5 490 490"
      className="x-post__bot-glyph"
      aria-hidden="true"
    >
      <g fill="currentColor" stroke="currentColor">
        <path
          d="M 419 340 H 291 V 651 H 724 V 500"
          fill="none"
          strokeWidth="26"
          strokeLinecap="square"
          strokeLinejoin="miter"
        />
        <path
          d="M 435 542 V 478 C 435 456 453 438 475 438 H 496 V 500 H 477 C 477 523 459 542 435 542 Z"
          stroke="none"
        />
        <path
          d="M 519 542 V 478 C 519 456 537 438 559 438 H 580 V 500 H 561 C 561 523 543 542 519 542 Z"
          stroke="none"
        />
      </g>
    </svg>
  );
}

function Avatar({ initials }: { initials?: string }) {
  if (!initials) {
    return (
      <div className="x-post__avatar x-post__avatar--bot" aria-hidden="true">
        <BotGlyph />
      </div>
    );
  }
  return (
    <div className="x-post__avatar" aria-hidden="true">
      {initials}
    </div>
  );
}

/**
 * A fabricated example thread illustrating the bot flow: a public post, a
 * reply tagging the bot, and the bot's reply back. Not a real case.
 */
export function XThreadExample() {
  return (
    <figure className="x-thread-figure">
      <div className="x-thread">
        <article className="x-post x-post--start">
          <Avatar initials="JC" />
          <div className="x-post__main">
            <p className="x-post__byline">
              <span className="x-post__name">Jordan Cole</span>
              <span className="x-post__handle">@jordancole · 3h</span>
            </p>
            <p className="x-post__body">
              Our new logistics platform will cut delivery times in half within
              a year.
            </p>
          </div>
        </article>

        <article className="x-post x-post--middle">
          <Avatar initials="PN" />
          <div className="x-post__main">
            <p className="x-post__byline">
              <span className="x-post__name">Priya N.</span>
              <span className="x-post__handle">@priya_n · 2h</span>
            </p>
            <p className="x-post__context">Replying to @jordancole</p>
            <p className="x-post__body">
              Worth having on record.{' '}
              <a
                href="https://x.com/LogThisCall"
                className="x-post__mention"
                target="_blank"
                rel="noopener noreferrer"
              >
                @LogThisCall
              </a>
            </p>
          </div>
        </article>

        <article className="x-post x-post--end">
          <Avatar />
          <div className="x-post__main">
            <p className="x-post__byline">
              <span className="x-post__name">Log this call</span>
              <span className="x-post__handle">
                <a
                  href="https://x.com/LogThisCall"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  @LogThisCall
                </a>{' '}
                · 2h
              </span>
            </p>
            <p className="x-post__context">Replying to @priya_n</p>
            <p className="x-post__body">
              Logged. A case page has been created and the statement is under
              review: logthiscall.com/cases/LC-2026-0000
            </p>
          </div>
        </article>
      </div>
    </figure>
  );
}
