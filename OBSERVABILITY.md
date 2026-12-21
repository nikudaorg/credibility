# What this site tells you, and how

As of 2026-08-05. Everything here reports to one Sentry project.

There are two halves, and the split is not cosmetic — it decides what you see
and what it costs.

| | Runs in | Reports via | Sees |
|---|---|---|---|
| **The site** | Vercel (Next.js) | `@sentry/nextjs` | Browser errors, render failures, middleware failures |
| **Everything else** | Convex | `convex/observability.ts` | Case actions, submissions, accounts, opt-outs, model panels, the X bot, scheduled jobs |

Almost everything worth being told about is in the second row. Convex
functions run in Convex's own runtime and never load the frontend's SDK, so
the Convex half speaks Sentry's ingest protocol directly over `fetch`. It
needs its own copy of the DSN — see **Setting it up**.

## The two streams

The `level` a notification carries decides which Sentry product it lands in,
which is what keeps this inside the free plan.

**`info` → Sentry Logs.** Billed by volume against 5 GB a month, which this
site cannot realistically exhaust. This is the activity feed: everything that
happened. Complete rather than sampled, because a partial record of a public
archive's own activity is worse than none.

**`warning` and above → Sentry Issues.** Billed against 5,000 events a month,
so reserved for the two things that are not a feed: something broke, or
something is waiting for a person. Each gets the issue workflow — assignment,
a resolved state, regression detection, and a mute button.

Issues are **fingerprinted on the event key**, not on the message. All
"panel failed" events are one issue with a count and a list of affected cases
inside it, not one issue per case. That is what makes muting a category
actually mute the category, and what stops a bad afternoon becoming two
hundred separate issues.

## Everything it can tell you

The complete set. It is a TypeScript union (`NoticeEvent` in
`convex/lib/observe.ts`), so a new notification cannot ship without being
added to it — but this table can still drift, so treat that file as the
authority.

Every entry carries `event`, `environment`, `deployment`, and where a case is
involved, `case_id` and `case_url` — a link straight to the case page.

### The activity feed — `info`, goes to Logs

| `event` | Fires when | Also carries |
|---|---|---|
| `case.history` | **Any** entry is appended to a case's public history | `kind`, `actor`, `sealed`, `detail`, `protocol_version` |
| `case.created` | A case is opened, by any of the three channels | `account`, `channel`, `submitter`, `source_url`, `awaiting_attribution` |
| `case.resubmitted` | A repeat request arrives for a case that already exists | `account`, `channel`, `submitter`, `request_url` |
| `user.created` | An account is provisioned — its first authenticated *write* | `handle` |
| `user.renamed` | An account changes its X handle | `previous_handle`, `handle` |
| `optout.bot` | Someone switches automated replies off or back on | `handle`, `direction` |
| `submission.refused` | A gate refuses a bot submission | `code`, `submitter`, `source_author` |
| `cron.ran` | Any scheduled job completes | `job`, plus per-job counts |

`case.history` is the broad one: all eight history kinds — `submission`,
`draft`, `publication`, `status`, `review`, `resolution`, `author-comment`,
`administrative` — arrive through it, because every history write in the
codebase goes through a single `appendHistory` chokepoint. Filter with
`event:case.history kind:publication`.

### Waiting for a person — `warning`, goes to Issues

| `event` | Fires when | Also carries |
|---|---|---|
| `moderator.attention` | A panel finishes and a case enters the review queue | `account`, `result`, `rerun`, `cost_usd`, `models` |
| `moderator.overdue` | Something has been waiting past the one-business-day reply | `overdue_count`, `oldest_case`, `oldest_reason`, `cases` |
| `optout.evaluation` | An account opts out of evaluation, or asks to be restored | `handle`, `direction`, `cases_suppressed` / `cases_awaiting_restoration` |
| `budget.warning` | The day's model spend crosses 80% of its ceiling | `spent_usd`, `limit_usd`, `day` |
| `budget.exhausted` | The ceiling is reached and panels start refusing | `spent_usd`, `limit_usd`, `blocked_case` |
| `webhook.rejected` | A request claiming to be from X fails its signature check | `signature_present` |
| `cron.failed` | A scheduled job completes but hits a cap that silently truncates its work | `job` |

`moderator.overdue` is aggregated: one notification naming the count and the
oldest case, never one per case.

### Something broke — `error`, goes to Issues

| `event` | Fires when | Also carries |
|---|---|---|
| `panel.failed` | A model run fails, so no draft exists to review | `error`, and the case it was for |
| `x.failure` | The X API fails, or a mention is dropped | `error`, `tweet_id`, `author` |
| `cron.failed` | A scheduled job throws and stops | `error`, `job` |

**Model provider outages arrive as `panel.failed`.** There is no separate
`provider.failure`, because `convex/lib/llm.ts` throws from plain functions
with no Convex context to report through, and inferring the provider from
error text would be guessing. The `error` attribute carries the provider's own
message, which names the model and the status it returned.

Browser and render errors arrive separately, from `@sentry/nextjs`, with no
`event` tag.

## Setting it up

1. **Create the Sentry project.** Platform: Next.js. One project for both
   halves — the `deployment` and `environment` tags separate them.

2. **Set the DSN in both places.** They are different stores and setting one
   does not set the other:
   - `NEXT_PUBLIC_SENTRY_DSN` in Vercel's project settings (and
     `.env.local` for local work).
   - `npx convex env set SENTRY_DSN https://…` — **and this is the one that
     matters**, since it carries everything in the tables above.

   Both are optional. Unset means that half reports nothing, which is a
   supported state rather than a broken one.

3. **Verify.** Convex dashboard → Functions → run `observability:selfTest`.
   It sends one entry down each channel and returns what Sentry actually
   said. Worth doing, because every failure mode of this transport is silent
   by design — a wrong DSN and a quiet day look identical.

4. **Protect the quota.** In order of how much they matter:
   - **Spike protection**: Settings → Spike Protection, on. Covers errors;
     does not cover logs, which do not need it.
   - **Per-key rate limit**: Settings → Projects → [project] → Client Keys
     (DSN) → Configure. A few hundred events an hour is a hard ceiling a
     runaway loop cannot spend the month against. Rate-limited events are
     dropped without being billed.
   - **Inbound filters**: Settings → Inbound Filters. Turn on legacy
     browsers, web crawlers, and localhost. Filtered events cost nothing,
     unlike anything dropped in the SDK.

5. **Source maps (optional).** Set `SENTRY_AUTH_TOKEN`, `SENTRY_ORG` and
   `SENTRY_PROJECT` in Vercel. Without them Sentry still records every
   browser error; it just cannot tell you which line.

## Alerts worth creating

Sentry sends nothing by default beyond new issues. These are the rules that
make the tables above into notifications. Mute any of them from the alert's
own page — the reason everything is fingerprinted by category is so that
muting one thing does not hide another.

**From Issues** (Alerts → Create Alert → Issues):

| Want | Rule |
|---|---|
| Everything that breaks | WHEN an issue is created, IF `level` equals `error` |
| The review queue | WHEN an issue is created, IF `event` equals `moderator.attention` |
| A broken promise | WHEN an issue is created, IF `event` equals `moderator.overdue` — this one is worth routing somewhere you will actually see it |
| Money | WHEN an issue is created, IF `event` equals `budget.warning` or `budget.exhausted` |
| Opt-outs | WHEN an issue is created, IF `event` equals `optout.evaluation` |
| Possible forgery | WHEN an issue is created, IF `event` equals `webhook.rejected` — one is noise, a run of them is not |

Scope each to `environment:production` unless you want preview deployments
paging you.

**From Logs** (Logs → build the query → Save as Alert):

| Want | Query |
|---|---|
| New cases | `event:case.created` |
| A case published | `event:case.history kind:publication` |
| An author responds | `event:case.history kind:author-comment` |
| New accounts | `event:user.created` |
| Bot opt-outs | `event:optout.bot` |
| Someone testing an opt-out | `event:submission.refused code:PARTICIPATION_EXCLUDED` |
| A handle changing hands | `event:user.renamed` |

**Scheduled jobs.** Each of the three is covered twice, because the two ways a
job can go wrong look nothing alike.

*It threw.* Reported as `cron.failed` at `error`, so it is already covered by
the "everything that breaks" rule above. Worth knowing that without this a
failed cron is only a red row in the Convex dashboard — nothing awaits a
scheduled function, so nothing else ever finds out. For the compliance job it
is the likely case rather than the exotic one: it opens by constructing the X
client, which throws whenever the X credentials are unset or wrong.

*It stopped being scheduled.* This produces no error at all, so it has to be
caught by absence. Every job emits `cron.ran` on completion — and only on
completion, since the heartbeat lives in the wrapper and is unreachable unless
the job returned. Alert on the silence:

| Job | Alert |
|---|---|
| `scheduled case review` (05:05 UTC) | fewer than 1 `event:cron.ran job:"scheduled case review"` in 26 hours |
| `X compliance check` (03:35, 15:35 UTC) | fewer than 1 `event:cron.ran job:"X compliance check"` in 14 hours |
| `moderator queue check` (07:45, 19:45 UTC) | fewer than 1 `event:cron.ran job:"moderator queue check"` in 14 hours |
| `clarification window reread` (00:15, 06:15, 12:15, 18:15 UTC) | fewer than 1 `event:cron.ran job:"clarification window reread"` in 8 hours |

The windows are wider than the gaps because the jobs run by the clock rather
than on an interval from the last deployment: a job that fires at a fixed hour
is either on time or missing, and the slack absorbs a late start without
paging anyone.

The reread is the one whose silence costs money later rather than sooner: it
is what redrafts a reading once the author's week to change the claim has
closed, so while it is dead every case keeps whatever was drafted from an
unfinished week. Its `panels_rerun` count on `cron.ran` is also the cheapest
place to see the second panel per case landing in the day's spend.

Nothing failing is exactly what a dead job looks like, which is why the
absence alert is not redundant with the error one.

A job that throws is therefore silent on `cron.ran` *and* loud on
`cron.failed` in the same window — the pair tells you it ran and broke, rather
than never ran at all.

## Known gaps

- **The bot going silent is not detected.** `TODO.md` records that a webhook
  can report `valid: true` while delivering nothing, and that recreating it
  should be the first suspicion. Detecting it needs a record of when an event
  last arrived, which is a schema addition nothing else wants yet. Until then,
  a silence in `event:x.failure` *and* `event:case.created channel:"the X
  bot"` is the manual check.
- **Web-form refusals are not counted.** `submission.refused` only covers the
  bot path, where a refusal is invisible to everyone but the person who got
  the reply. The web form shows its refusal to the submitter, so the signal is
  weaker and the instrumentation is not there.
- **Log attributes are all strings**, so Sentry can filter and count them but
  not chart `cost_usd` as a number. Count-based alerts — which is what all of
  the above are — work regardless.
- **`user.created` fires on an account's first authenticated *write*, not its
  first sign-in.** Provisioning is lazy (`convex/lib/auth.ts`). Someone who
  signs in and only reads is never provisioned and never reported.
- **One business day is approximated in UTC and ignores public holidays**
  (`oneBusinessDayAfter` in `convex/observability.ts`). It errs toward
  reporting early, which is the right direction for a promise.
- **If the Convex deployment is ever on a Pro plan**, Convex's own Sentry
  integration (Deployment Settings → Integrations) reports uncaught exceptions
  with richer tags than anything here. It would duplicate `panel.failed` and
  `x.failure` rather than replace them; enable it only if the duplication is
  worth the extra detail.
