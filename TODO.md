# Still to do

As of 2026-08-04. What has shipped is in the git history and in the protocol
version list on `/protocol`; this file is only what is left.

## Blocking a public launch

- **Fill in the operator details.** `src/data/legal.tsx` has four live
  placeholders — `[operator name]`, `[postal address]`, `[governing law]`,
  `[supervisory authority]` — and they render as-is on `/terms` and
  `/privacy`. A site publishing material about named living people has to say
  who is behind it.
- **Turn off username editing in the Clerk dashboard.** Authorship, author
  comments, and opt-out-link consumption all compare X handles
  (`convex/lib/auth.ts`), so an editable username lets someone claim another
  person's authorship. Nothing in the repo can assert this setting; see the
  comment at the top of `convex/admin.ts`.
- **Decide about author notification.** Nothing tells an account that a case
  naming it exists. The rules no longer promise it, so this is honest rather
  than broken — but the whole author-rights bargain assumes the author finds
  out somehow. Build it, or accept that discovery is the submitter's doing.
- **Production deployment.** Clerk production instance, Convex prod env vars,
  the domain, and a seed decision (the example data in `convex/seed.ts` is
  fictional but renders identically to a real case).
- **CAPTCHA or bot protection on the submission form.** Undecided. Sign-up is
  the only cost of a submission today and X accounts are free.

## Known gaps, not blocking

- **Coordinated-submission detection.** Nothing keys on the *target*: one
  account can open many cases about one person, and many accounts can do it
  together, with no signal recorded. Stated as out of scope in
  `convex/lib/cases.ts`.
- **No tests.** `convex-test` is not wired up; the authz-sensitive functions
  (`authors.ts`, `comments.ts`, the bot ingestion path) have no coverage.
  `playwright-core` in devDependencies is a leftover.
- **Full WCAG 2.1 AA audit.** A focused pass was done; a real audit was not.
- **A backup/export of Convex data.**
- **Moderator response SLA.** Every case page and the rules promise a reply
  within one business day. Nothing makes that true, but it is now at least
  *observed*: `moderator.overdue` fires twice a day for anything past the
  window (`OBSERVABILITY.md`). Someone still has to be watching Sentry.
- **The bot going silent is still undetectable.** A webhook that carries no
  events lists as `valid: true` and delivers nothing, and no notification
  covers that — it needs a record of when an event last arrived, which is a
  schema addition nothing else wants yet. See the gaps in `OBSERVABILITY.md`.

## First-run verification

Nothing in the panel has run against a real provider key. Watch for:

- Whether Anthropic accepts a JSON schema and the web-search tool in **one**
  request. The search-then-extract fallback was removed deliberately, so a
  refusal is now a hard failure rather than a quieter answer — this is the
  first thing to check on the first real run.
- Whether xAI accepts `web_search` + `x_search` combined with `text.format`
  structured output in one call, and whether `convex/lib/llm.ts` reads its
  `output`/`usage` shape correctly.
- Whether `includes.users` carries a *different* replied-to author. The
  2026-08-01 live test had the mention replying to the submitter's own post,
  so author and replied-to user were the same person — the common case is
  still unverified. `resolveSourceAuthor` covers it if not.
- `reviewDate` backfill on any case published before v1.3. `checkReviews`
  does it on first run; its legacy pass is capped at 500 rows and warns.
- **The clarification-window reread has never fired.** A case is drafted
  within minutes of being logged, so nearly every case gets a second full
  panel run when the author's week is up (`clarification window reread` in
  `convex/crons.ts`) — budget for roughly two panels per case, not one. Each
  reread puts the case back in the review queue while leaving its published
  reading on the page, so the queue can hold drafts for cases that do not look
  like they are waiting. Cases logged before this shipped have no
  `clarificationReviewDue` and are never reread; they were drafted under the
  old rule and a moderator can rerun them by hand.

## Operational notes worth keeping

- **One webhook per X account**, not per app. Prod holds the slot; never run
  `setupWebhook` on dev, because whether `webhooks.create` errors at the cap
  or silently replaces the registration is untested.
- **A webhook created before the X Activity API carries no XAA events.** It
  will validate, answer CRC, and list as `valid: true` while delivering
  nothing. If the bot goes silent, recreate the webhook before suspecting
  anything else.
- **Credentials differ per endpoint on the same resource family**: listing
  subscriptions needs user context, deleting needs app-only, creating needs
  user context. Do not infer one from its sibling.
- **`GET /2/webhooks` is eventually consistent.** A deleted webhook still
  appears in the list for a while; re-run `setupWebhook` once it catches up.
- **Crons run on fixed UTC times, not on deployment.** They used to be
  intervals, which measured from the push and so ran the whole set on every
  deploy; `convex/crons.ts` now schedules each one by the clock. A dev
  deployment still spends at those times if it holds real credentials, so
  leave the model keys unset there.
