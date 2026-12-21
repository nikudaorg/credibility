# Testing the bot without tweeting in public

Three things reach X, and they are gated separately.

1. **The reply** — `client.posts.create`, reached only through `tryReply` in
   `convex/xBotActions.ts`. The one publicly visible call. Gated by
   `X_DRY_RUN`.
2. **The post-context read** — one `GET /2/tweets` per case, in
   `convex/xContextActions.ts`, fetching the source post plus whatever it
   replies to or quotes. Cached in `postContexts` and shared by every model
   in the panel, so it is one read per case, not one per model or per stage;
   no model is given a tool that could go and read more. Gated by
   `readsSuppressed()` — `X_DRY_RUN` *without* `X_ALLOW_READS`.
3. **The source-author lookup** — conditional. XAA names the post a mention
   replies to by ID but carries its author's *handle* only if X expands that
   user into `includes.users`, with no parameter to make it. When the handle
   is absent, `resolveSourceAuthor` buys it with one `GET /2/tweets`, after
   every free gate in `logFromMention` has passed. Same gate as (2).

A mention the bot declines to answer costs nothing beyond the delivery.

A read that fails is no longer cached. Failures throw and nothing is stored,
so a rerun genuinely retries — and a case whose post cannot be read does not
get a panel at all, rather than one reasoning from the URL alone.

What else touches X is a one-time manual registration (`webhooks.create`,
`activity.createSubscription`) and non-public account plumbing
(`compliance.createJobs`).

Two flags, doing two different jobs. `X_DRY_RUN` suppresses only the reply;
`X_ALLOW_READS` re-enables the reads it would otherwise suppress. They were
one flag once, and the conflation had a sharp edge: a deployment configured
to be silent was also blind, so the panel was asked to interpret a post
nobody had fetched. Setting both is the pre-release configuration — listens,
researches and drafts against real posts, says nothing in public, and spends
(X reads plus roughly $0.05–0.10 a panel run), which is why reads are opt-in:

```bash
npx convex env set X_DRY_RUN 1      # never post in public
npx convex env set X_ALLOW_READS 1  # but do read, so drafting works
```

Budget for two panels and two reads per case, not one. Seven days after each
source post, the `clarification window reread` cron reruns that case's panel
and refetches its post context, because the author's week to change what the
post claims has closed (the rules, "Context and the time boundary"). On a
deployment with `X_DRY_RUN` set but not `X_ALLOW_READS`, those rereads fail
the same way a first run does — the read is suppressed, the panel throws, and
`panel.failed` fires — a week after the fact rather than at submission.

With `X_DRY_RUN` set, `tryReply` logs `[X_DRY_RUN] suppressed reply to <id>:
<text>` instead of posting, so the reply wording stays reviewable in the
Convex logs. It defaults to **off** — an absent value has to mean "post
normally", or a forgotten variable would silently mute production. The cost
is that a fresh dev deployment can post until you set it, so set it first,
before the X credentials.

The four layers below go from no X involvement at all to the full loop. Each
one buys coverage the one before it cannot.

---

## Layer 1 — everything downstream of X, no X credentials

`POST /bot/submissions` exists for this (`convex/http.ts`). It is the bot's
fallback path and takes the same route into the system as a real mention,
starting from a source URL.

```bash
curl -sS -X POST "$CONVEX_SITE_URL/bot/submissions" \
  -H "x-bot-key: $BOT_API_KEY" -H 'content-type: application/json' \
  -d '{"sourceUrl":"https://x.com/someone/status/1234567890","submitterHandle":"testuser"}'
```

Covers source-URL validation (`lib/cases.ts`, including the
`x.com.evil.com`-style rejections), the dedup key, rate limiting, opt-out,
case-ID allocation, the drafting stage, the moderation queue and the case
page. This is the bulk of the surface, and none of it needs an X app.

Does **not** cover: webhook parsing, signature verification, or the gates in
`submissions.logFromMention` that only a mention reaches.

## Layer 2 — signed webhook deliveries, no real mention

X signs each delivery with HMAC-SHA256 over the raw body, keyed by the
consumer secret. You hold that secret, so you can mint valid deliveries:

```bash
scripts/x-webhook.sh crc                     # CRC challenge, verified locally
scripts/x-webhook.sh mention 1234567890      # post.mention.create, a reply
scripts/x-webhook.sh bare 1234567891         # mention replying to nothing
scripts/x-webhook.sh unresolved 1234567892   # reply with no source author
scripts/x-webhook.sh carried 1234567893 1234567890  # handle inherited, not typed
scripts/x-webhook.sh event '{"data":{"event_type":"post.mention.create"}}'
scripts/x-webhook.sh forged                  # must come back 401
```

The first three mention shapes are the three branches of `extractMentions`,
and the third is the one worth exercising deliberately: it mints a reply
whose replied-to user is *absent* from `includes.users`, which is what sends
`processMentions` to the fallback lookup. With reads suppressed the mention
is dropped with a suppression log; with `X_ALLOW_READS=1` it costs one read
and proceeds.

`carried` parses the same as `mention` and differs only in its text: it is a
reply that says "Cool. How does this work?" and carries `@LogThisCall` only
because X copied it down from the post being replied to. Deliver it with the
`srcId` of a mention you delivered earlier, as above, and it must draw
silence. Deliver it against a source the bot has never seen tagged and it is
accepted — the same text, read the opposite way, which is the whole point of
the check. See layer 3.

Every reply's text in these fixtures now opens with `@target`, because a real
one does: X puts the handles of the post being replied to at the front of the
text, and the timeline hides them above the post rather than showing them in
it. Fixtures without that prefix are what let an intent check ship believing
every `@LogThisCall` in a text had been typed by its author.

Run `forged` and confirm the 401 — it proves the signature check is
load-bearing. A 200 there means anyone on the internet can spend your X API
quota.

If you hand-roll these with `curl`, use `printf '%s'` and `--data-raw`. A
trailing newline changes the body, so it changes the HMAC, and you get a 401
that looks like a bug in the signature check rather than in your command.

Covers the CRC handler and its token-charset restriction, signature
verification, `extractMentions`, and the scheduler handoff to
`processMentions`.

**Both halves are now confirmed against the live API**, the transport since
2026-07-29 and the payload since 2026-08-01, so this layer tests against a
known-correct target rather than against its own assumptions.

The handshake matches X's V2 Webhooks reference and did not change with the
move to XAA: the `crc_token` param, the `{"response_token": "sha256=…"}`
reply, the `x-twitter-webhooks-signature` header, and HMAC-SHA256 over the
raw body. The `/2/webhooks` *endpoint* is shared between Account Activity and
XAA — but an individual webhook is not interchangeable between them. One
registered before the move to XAA validates and lists identically and carries
no XAA events at all. See "When the bot goes silent".

The payload is X's documented XAA envelope — one event per delivery,
discriminated by `data.event_type`, with a v2 post under `data.payload`:

```
{ data: { event_uuid, event_type, filter, tag, payload, includes } }
```

Two fields in it are load-bearing — without them no case opens — and X's own
`post.mention.create` example is not a reply, so it shows neither. Both were
confirmed against a real delivery on 2026-08-01:
`referenced_tweets: [{type: "replied_to", …}]` and `in_reply_to_user_id`.
There is no fallback for the first, so if `bare` counts climb on deliveries
you know were replies, that is where to look.

Worth recording, since it is why `idString` still rejects numbers: the *AAA*
delivery of 2026-07-29 showed numeric IDs arriving **already rounded** —
`"id": 2082585679297450200` alongside `"id_str": "2082585679297450202"`. A v2
post object has no such number/string pair, so the hazard is gone, but the
check stays as an assertion of that rather than a workaround for it.

Three log lines matter here, and they are deliberately distinct:

- `no mentions extracted` — nothing recognised at all. The tripwire. Pair it
  with the raw payload logged above. A legacy AAA delivery now lands here,
  which is the intended loud failure if the old subscription is still alive.
- `unsubscribed event types delivered` — something other than
  `post.mention.create` arrived, so the subscription set has drifted from
  what is parsed. Billable, and producing nothing.
- `not replying to a post` — ordinary and cheap: someone tagged the bot in a
  post that replies to nothing. No response is sent.

## Layer 3 — the gates and case creation, with no X calls at all

`processMentions` takes the parsed mention rather than an ID, so `npx convex
run` can drive the whole decision path without the webhook and without
spending anything on X:

```bash
npx convex run xBotActions:processMentions '{"mentions":[{
  "tweetId":"1234567890",
  "text":"@target @LogThisCall log this!",
  "authorHandle":"someone",
  "authorUserId":"999",
  "sourceTweetId":"1111111111",
  "sourceAuthorHandle":"target"
}]}'
```

There is no `posts.getById` any more, and with `sourceAuthorHandle` supplied
there is no fallback lookup either, so this layer costs zero X reads. What it
exercises is `submissions.logFromMention`, which is where every gate lives:
dedupe by tweet ID, the block list, bot-authored and non-mention rejection,
bot opt-out, one-reply-per-(mentioner, source post) per hour, the submitCase
rate limit, and case creation.

Vary one field at a time to test a gate. Reuse a `tweetId` to see dedupe
return silence; add the author to `xBlockedUsers` to see the block list bite;
set `authorHandle` to the bot's own to see it ignored; strip `@LogThisCall`
from the text to see intent rejection.

Intent is the gate to be most careful with, because the text field is the
one place these fixtures can be unrealistic without looking it. `text` must
be what X sends, which for a reply begins with the handles X carried over
from the post being replied to. `addressedToBot` requires `@LogThisCall` in
what the author *typed* — the text after that carried run — and when it
appears only inside the run it falls back to asking whether the source post
is one the bot has already seen tagged. So:

- `"@target @LogThisCall log this"` under a source nobody tagged — accepted.
  Ambiguous by construction: X prepends handles in exactly the position an
  author would type one, so this shape has to be read as intent.
- The same text under a source that *was* a mention — silence. The parent is
  then a request to the bot, not a claim, and everything below it inherits
  the handle whether or not anyone typed it.
- `"@target Cool. How does this work?"` with `@LogThisCall` in the carried
  prefix — silence, once the parent is on record. This is the 2026-08-07
  bug: a bystander replying in a thread got a case opened on the post they
  were replying to.
- `sourceAuthorHandle` set to the bot's own handle — silence. A reply to
  something the bot posted has no claim under it to log.

Note that this makes source posts stateful in a way they were not: a
`sourceTweetId` you previously delivered as a `mention` will silence replies
to it from then on. Use a fresh source ID when you mean to test acceptance.

Two things changed shape with XAA. There is no `authorIsBlockedByUs` — Account
Activity attached a `user_has_blocked` flag to every delivery and XAA sends no
equivalent, so `xBlockedUsers` is now the only block gate. And `sourceTweetId`
is required rather than optional: a mention that replies to nothing is dropped
in `xWebhookHttp.ts` and never reaches here, because the rules give no
automated "no" and the old "reply directly to the post" guidance was exactly
that. Omit `sourceAuthorHandle` instead to exercise the fallback lookup.

Note the dedupe is persistent, so a `tweetId` you have already used will
return silence forever. Use a fresh one per run. Likewise the reply window
means a second run for the same (author, source post) pair inside an hour is
silent by design — that is the protection working, not a failure.

With `X_DRY_RUN=1` the reply is logged rather than posted, so even the write
side is safe.

## Layer 4 — the full loop, privately

Set the bot account to **protected**. Its replies are then visible only to
approved followers, so real mentions from an alt account round-trip end to
end without anything reaching the public timeline. This is the only layer
that exercises a real delivery end to end, so check the Convex logs for the
`X webhook event:` line and reconcile it with `extractMentions`.

**Settled on 2026-08-01**, by a real mention that was delivered, parsed,
gated and opened a case. `referenced_tweets` carried a `replied_to` entry and
`in_reply_to_user_id` was present, so both fields the parser depends on are
confirmed rather than assumed.

One thing that test did *not* settle, because the mention replied to the
submitter's own post: author and replied-to user were the same person, so
`includes.users` only had to carry one handle to satisfy both roles. Whether
it carries a *different* replied-to author is still open — and that is the
ordinary case, since people will log other people's posts. **Reply to someone
else's post to close this.** If the handle is absent, `resolveSourceAuthor`
buys it with one read, so nothing breaks where reads are enabled; where they
are not, the mention is dropped with a warning.

Three caveats. A reply still notifies whoever you replied to, protected or
not. Verify empirically that XAA delivers normally for a protected account;
the docs do not settle it. And the fallback only runs where reads are
enabled — see the flag split below.

### When the bot goes silent

Nothing arrives and nothing is logged, because a delivery that never happens
logs nothing. Three internal actions exist for exactly this, in the order
worth running them:

```bash
npx convex run xBotActions:inspectWebhook   # what X thinks is registered
npx convex run xBotActions:revalidateWebhook '{"webhookId":"…"}'
npx convex run xBotActions:replayWebhook \
  '{"webhookId":"…","fromDate":"yyyymmddhhmm","toDate":"yyyymmddhhmm"}'
```

`revalidateWebhook` forces a CRC; a matching `X webhook CRC challenge
answered` in the logs within seconds proves X can still reach the endpoint
*now*, which X's own `valid` flag does not, since it answers from its last
check. `replayWebhook` asks X to re-send a window: something arriving is
conclusive (the event existed and was attempted), nothing arriving is
suggestive but not proof — though it becomes proof if a *different* event
from the same window does come back.

**Check the webhook's age first.** A webhook registered before the move to
XAA does not carry XAA events, while validating and listing exactly like one
that does. That single fact cost an evening. Delete it and re-register:

```bash
npx convex run xBotActions:deleteWebhook '{"webhookId":"…"}'
npx convex run xBotActions:setupWebhook   '{"recreateSubscription":true}'
```

`GET /2/webhooks` is eventually consistent, so a just-deleted webhook may
still be listed and get "reused" — if the create then fails with
`WebhookIdInvalid`, wait and run `setupWebhook` again.

## Costs and surprises on a dev deployment

`convex/crons.ts` schedules three jobs that spend, at fixed UTC times. They no
longer fire on deployment — every job here is on a wall-clock schedule rather
than an interval, so pushing to a deployment is not itself an event that reads
X or starts panels — but they do keep running on whatever deployment holds
them, at their hour, whether or not anyone is watching:

- **X compliance check**, 03:35 and 15:35 — calls the real X compliance API.
- **Scheduled case review**, 05:05 — opens a review for any case whose
  `reviewDate` has arrived and triggers the model panel on it. Note this fires
  *before* deadlines as well as after them, since the point of the review date
  is to catch a case whose outcome is already settled.
- **Clarification window reread**, 00:15, 06:15, 12:15 and 18:15 — reruns the
  panel on any case whose seventh day since the source post has passed, post
  context included.

None is publicly visible, but all three spend money unprompted. Leave the model
keys unset on a dev deployment: the panel now *requires* both providers and
throws without them, so no run gets as far as spending. `X_DRY_RUN=1` without
`X_ALLOW_READS` stops the X spend the same way.

Also: `setupWebhook` registers against whatever deployment you run it on, and
X caps how many webhooks an app may register. Don't run it on dev while prod
holds a registration you care about.

## Not yet covered

There is no automated test suite. `playwright-core` is in `devDependencies`
with no config and no specs — a leftover, not a foundation. Everything above
is manual, which is honest but means nothing here guards against regression.
