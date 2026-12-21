#!/usr/bin/env bash
#
# Mint signed X webhook deliveries against a Convex deployment, so the
# inbound half of the bot can be exercised without a real mention.
#
# X signs each delivery with HMAC-SHA256 over the raw request body, keyed by
# the app's consumer secret. Since you hold that secret, you can produce
# valid signatures yourself — see TESTING.md, layer 2.
#
# Usage:
#   scripts/x-webhook.sh crc [token]                  # CRC challenge, verified locally
#   scripts/x-webhook.sh mention <tweetId> [srcId]    # post.mention.create, a reply
#   scripts/x-webhook.sh bare <tweetId>               # mention replying to nothing
#   scripts/x-webhook.sh unresolved <tweetId> [srcId] # reply whose source author is absent
#   scripts/x-webhook.sh carried <tweetId> [srcId]    # reply that only inherited the handle
#   scripts/x-webhook.sh event '<json>'               # arbitrary payload
#   scripts/x-webhook.sh forged                       # unsigned; MUST be rejected 401
#
# The first three mention shapes correspond to the three branches in
# xWebhookHttp.ts: a reply that carries everything, a mention that replies to
# nothing (silently ignored), and a reply whose replied-to author is missing
# from `includes.users` — the case that sends xBotActions to buy the handle
# with a lookup, and the one X's own docs never show.
#
# `carried` is not a fourth branch there — it parses identically to `mention`
# — but a fourth outcome in submissions.logFromMention: someone replying in
# a thread who never addressed the bot, whose text carries the handle anyway.
#
# Environment:
#   CONVEX_SITE_URL          e.g. https://your-deployment.convex.site
#   X_API_CONSUMER_SECRET    falls back to `npx convex env get`
#   X_BOT_USERNAME           falls back to `npx convex env get`
#
set -euo pipefail

die() { printf 'error: %s\n' "$1" >&2; exit 1; }

# `convex env get` is the source of truth for a deployed value, so prefer an
# explicit shell override but fall back to it rather than making the caller
# copy secrets around by hand.
resolve() {
  local name="$1" value="${2:-}"
  if [[ -n "$value" ]]; then printf '%s' "$value"; return; fi
  npx --no-install convex env get "$name" 2>/dev/null || true
}

# CONVEX_SITE_URL is a Convex *system* variable, so `convex env get` does not
# return it — it only knows the ones you set. Derive it instead from the
# deployment URL `convex dev` writes to .env.local: the HTTP-actions origin is
# the same subdomain on .convex.site rather than .convex.cloud.
resolve_site_url() {
  if [[ -n "${CONVEX_SITE_URL:-}" ]]; then printf '%s' "$CONVEX_SITE_URL"; return; fi
  [[ -f .env.local ]] || return 0
  local cloud
  cloud="$(grep -aoE 'https://[a-z0-9-]+\.convex\.cloud' .env.local | head -n1 || true)"
  [[ -n "$cloud" ]] && printf '%s' "${cloud%.convex.cloud}.convex.site"
}

# -A keeps the output on one line. A 32-byte HMAC base64s to 44 chars so it
# would not wrap anyway, but relying on that is how a signer breaks later.
sign() { printf '%s' "$1" | openssl dgst -sha256 -hmac "$SECRET" -binary | openssl base64 -A; }

# printf '%s' rather than echo throughout: a trailing newline changes the
# body, hence the HMAC, and the result is a 401 that looks like a bug in the
# signature check rather than in this script.
post() {
  local body="$1" sig="$2"
  curl -sS -w '\n-> HTTP %{http_code}\n' -X POST "$SITE_URL/x/webhook" \
    -H 'content-type: application/json' \
    -H "x-twitter-webhooks-signature: $sig" \
    --data-raw "$body"
}

usage() {
  cat >&2 <<'EOF'
Mint signed X webhook deliveries against a Convex deployment.

  x-webhook.sh crc [token]                  CRC challenge, verified locally
  x-webhook.sh mention <tweetId> [srcId]    post.mention.create, a reply
  x-webhook.sh bare <tweetId>               mention replying to nothing
  x-webhook.sh unresolved <tweetId> [srcId] reply whose source author is absent
  x-webhook.sh carried <tweetId> [srcId]    reply that only inherited the handle
  x-webhook.sh event '<json>'               arbitrary payload
  x-webhook.sh forged                       unsigned; MUST be rejected 401

Needs CONVEX_SITE_URL, X_API_CONSUMER_SECRET and X_BOT_USERNAME (the last two
fall back to `npx convex env get`). See TESTING.md.
EOF
  exit 1
}

# The X Activity API envelope: one event per delivery, discriminated by
# event_type, with a v2 post under `data.payload` and every handle only in
# `data.includes.users`. Mirrors docs.x.com/x-api/activity/event-payloads.
#
# The reply shapes open their text with "@target ", because a real reply's
# text does: X prepends the handles of the post being replied to, and the
# timeline then hides them. Getting that wrong here is what let the intent
# check ship believing every "@LogThisCall" in a text had been typed.
#
# $1 tweetId, $2 source tweet id (empty for a bare mention), $3 whether to
# include the replied-to user in includes.users, $4 the post's text.
mention_body() {
  local tweet_id="$1" source_id="$2" include_source_author="$3" text="$4"
  local referenced='' reply_to='' source_user=''
  if [[ -n "$source_id" ]]; then
    referenced=",\"referenced_tweets\":[{\"type\":\"replied_to\",\"id\":\"$source_id\"}]"
    reply_to=',"in_reply_to_user_id":"888"'
    [[ "$include_source_author" == yes ]] && source_user=',{"id":"888","username":"target"}'
  fi
  printf '%s' "{\"data\":{\"event_uuid\":\"$tweet_id\",\"event_type\":\"post.mention.create\",\"filter\":{\"user_id\":\"777\"},\"tag\":\"log-this-call mentions\",\"payload\":{\"id\":\"$tweet_id\",\"text\":\"$text\",\"author_id\":\"999\"$referenced$reply_to},\"includes\":{\"users\":[{\"id\":\"999\",\"username\":\"tester\"}$source_user]}}}"
}

cmd="${1:-}"
# Dispatch is validated before the environment is resolved, so a bare
# invocation prints usage rather than complaining about a missing variable.
case "$cmd" in
  crc|mention|bare|unresolved|carried|event|forged) ;;
  *) usage ;;
esac

SITE_URL="$(resolve_site_url)"
SECRET="$(resolve X_API_CONSUMER_SECRET "${X_API_CONSUMER_SECRET:-}")"
BOT="$(resolve X_BOT_USERNAME "${X_BOT_USERNAME:-}")"
BOT="${BOT#@}"
[[ -n "$SITE_URL" ]] || die "set CONVEX_SITE_URL (no .convex.cloud URL found in .env.local to derive it from)"
[[ -n "$SECRET" ]] || die "X_API_CONSUMER_SECRET is not set and could not be read from the deployment"
SITE_URL="${SITE_URL%/}"

# Only the mention shapes need it, and they need it to be right: the text has
# to contain @<bot> or submissions.logFromMention drops the mention as
# unintended, which looks identical to a parse failure from outside.
case "$cmd" in
  mention|bare|unresolved|carried)
    [[ -n "$BOT" ]] || die "X_BOT_USERNAME is not set and could not be read from the deployment"
    ;;
esac

case "$cmd" in
  crc)
    token="${2:-testcrctoken1234}"
    # Must satisfy CRC_TOKEN_RE in xWebhookHttp.ts — base64/base64url only.
    [[ "$token" =~ ^[A-Za-z0-9+/=_-]{1,200}$ ]] \
      || die "token must match [A-Za-z0-9+/=_-]{1,200} or the handler rejects it as malformed"
    printf 'GET %s/x/webhook?crc_token=%s\n' "$SITE_URL" "$token"
    response="$(curl -sS "$SITE_URL/x/webhook?crc_token=$token")"
    printf '%s\n' "$response"
    expected="sha256=$(sign "$token")"
    if [[ "$response" == *"$expected"* ]]; then
      printf '\nOK: response_token matches locally computed %s\n' "$expected"
    else
      printf '\nMISMATCH: expected %s\n' "$expected" >&2
      exit 1
    fi
    ;;
  mention|bare|unresolved|carried)
    tweet_id="${2:-}"
    [[ -n "$tweet_id" ]] || die "usage: $0 $cmd <tweetId> [sourceTweetId]"
    [[ "$tweet_id" =~ ^[0-9]+$ ]] || die "tweetId must be numeric"
    source_id=''
    if [[ "$cmd" != bare ]]; then
      source_id="${3:-1111111111111111111}"
      [[ "$source_id" =~ ^[0-9]+$ ]] || die "sourceTweetId must be numeric"
    fi
    include_source_author=yes
    [[ "$cmd" == unresolved ]] && include_source_author=no
    # `carried` types nothing at the bot: the handle is in the text only
    # because X copied it down from the post being replied to. Whether that
    # earns silence depends on the source post being one the bot has seen
    # tagged — deliver `mention <srcId>` first to make it so.
    text="@target @$BOT log this"
    [[ "$cmd" == bare ]] && text="@$BOT log this"
    [[ "$cmd" == carried ]] && text="@target @$BOT Cool. How does this work?"
    body="$(mention_body "$tweet_id" "$source_id" "$include_source_author" "$text")"
    post "$body" "sha256=$(sign "$body")"
    ;;
  event)
    body="${2:-}"
    [[ -n "$body" ]] || die "usage: $0 event '<json>'"
    post "$body" "sha256=$(sign "$body")"
    ;;
  forged)
    # Negative test: proves the signature check is load-bearing. A 200 here
    # means anyone on the internet can spend your X API quota.
    body='{"data":{"event_type":"post.mention.create","payload":{"id":"1"}}}'
    printf 'Expecting HTTP 401.\n'
    post "$body" 'sha256=not-a-real-signature'
    ;;
  *)
    usage
    ;;
esac
