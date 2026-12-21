'use node'

import { v } from 'convex/values'
import { internal } from './_generated/api'
import { reportingFailures } from './lib/observe'
import { internalAction } from './_generated/server'
import { readsSuppressed, xAppOnlyBearer } from './lib/xClient'
import type { PostContext, RelatedPost } from './lib/postContext'
import { postContextFields } from './schema'

/**
 * The one X read the model pipeline makes.
 *
 * `GET /2/tweets` batched with expansions returns, in a single billable
 * request: the source post's full text and real timestamp, the post it
 * replies to or quotes, and the handles of both authors. That is the whole
 * shared context bundle for a case, so the cost is one read per case rather
 * than one per model, per stage, or per rerun.
 *
 * App-only rather than user-context: this is a public-content read that needs
 * no acting user, and app-only is the credential the webhook-management half
 * already mints and caches.
 *
 * Note on IDs: only ever pass IDs derived from `id_str` or from a permalink.
 * X's v1.1 webhook payload also carries a numeric `id` that is rounded and
 * therefore wrong, and a rounded ID looks up a different post rather than
 * failing.
 */

const TWEET_FIELDS = [
  'created_at',
  'text',
  'author_id',
  'conversation_id',
  'referenced_tweets',
  'note_tweet',
].join(',')

const EXPANSIONS = ['referenced_tweets.id', 'author_id', 'referenced_tweets.id.author_id'].join(',')

interface XTweet {
  id: string
  text?: string
  created_at?: string
  author_id?: string
  conversation_id?: string
  referenced_tweets?: Array<{ type: string; id: string }>
  /** Present on posts over the classic length limit; its text is the full text. */
  note_tweet?: { text?: string }
}

interface XUser {
  id: string
  username?: string
  name?: string
}

interface XTweetsResponse {
  data?: XTweet[]
  includes?: { tweets?: XTweet[]; users?: XUser[] }
  errors?: Array<{ title?: string; detail?: string }>
}

const REFERENCE_KIND: Record<string, RelatedPost['kind']> = {
  replied_to: 'replied-to',
  quoted: 'quoted',
  retweeted: 'reposted',
}

/** A note tweet carries the untruncated text; prefer it where present. */
function fullText(tweet: XTweet): string {
  return tweet.note_tweet?.text ?? tweet.text ?? ''
}

/**
 * Fetch the bundle for a post, or return the cached one.
 *
 * Skipped when reads are suppressed (lib/xClient.ts) or the X credentials are
 * unset, and the skip is recorded rather than retried: a dev deployment must
 * be able to exercise the whole pipeline at zero X spend, and a cache row
 * saying "not fetched" is what stops every subsequent panel run from trying
 * again. A skipped bundle is not a failure — the panel runs without it and
 * the researchers say so in their reports.
 *
 * Worth knowing what a skip actually costs, because it is easy to read as
 * harmless: without this bundle the researchers never see the post's text,
 * so the honest conclusion available to them is that the claim cannot be
 * recovered. The pipeline runs to completion and produces nothing usable.
 * That is the intended behaviour on a zero-spend deployment, and the reason
 * X_ALLOW_READS exists for the deployments where it is not what you want.
 */
export const ensure = internalAction({
  args: { tweetId: v.string() },
  returns: v.object(postContextFields),
  handler: async (ctx, { tweetId }): Promise<PostContext> => {
    const cached = await ctx.runQuery(internal.postContexts.get, { tweetId })
    if (cached) return cached

    /**
     * Reported separately from the panel failure it causes, because the two
     * have different fixes.
     *
     * Every throw below ends the run that called it, and the wrapper in
     * interpretations.ts will say so. But "no draft for LC-2026-0007" and "X
     * is not answering" are different problems: the first is one case, the
     * second is every case until it clears, and only the second is worth
     * checking X's status page over. Naming it here also separates the
     * misconfigurations — no credentials, reads switched off — from an
     * outage, which otherwise look identical from downstream.
     */
    return await reportingFailures(
      ctx,
      {
        event: 'x.failure',
        what: `Reading post ${tweetId} from X`,
        group: 'post-read',
        attributes: { tweet_id: tweetId },
      },
      async (): Promise<PostContext> => {
        if (readsSuppressed()) {
          throw new Error(
            'X reads are disabled (X_DRY_RUN without X_ALLOW_READS), so the post cannot be read and no panel can run.',
          )
        }
        if (!process.env.X_API_CONSUMER_KEY || !process.env.X_API_CONSUMER_SECRET) {
          throw new Error('No X API credentials are configured, so the post cannot be read.')
        }

        const url = new URL('https://api.x.com/2/tweets')
        url.searchParams.set('ids', tweetId)
        url.searchParams.set('tweet.fields', TWEET_FIELDS)
        url.searchParams.set('expansions', EXPANSIONS)
        url.searchParams.set('user.fields', 'username,name')
        const response = await fetch(url, {
          headers: { authorization: `Bearer ${await xAppOnlyBearer()}` },
          signal: AbortSignal.timeout(20_000),
        })
        if (!response.ok) {
          throw new Error(`Post lookup failed: HTTP ${response.status} ${await response.text()}`)
        }
        const body = (await response.json()) as XTweetsResponse
        const source = body.data?.find((tweet) => tweet.id === tweetId)
        if (!source) {
          // Deleted, private, or from a suspended account. A real answer rather
          // than a transport failure, but still no basis for a case: it throws
          // like the rest, and a moderator sees the failure on the queue.
          const detail = body.errors?.[0]?.detail ?? body.errors?.[0]?.title
          throw new Error(
            `X returned no post for ${tweetId}${detail ? `: ${detail}` : '. It may be deleted, private, or from a suspended account.'}`,
          )
        }

        const users = new Map((body.includes?.users ?? []).map((user) => [user.id, user]))
        const referenced = new Map((body.includes?.tweets ?? []).map((tweet) => [tweet.id, tweet]))
        const author = source.author_id ? users.get(source.author_id) : undefined
        const authorHandle = author?.username?.toLowerCase()
        // The author is what the attribution check compares against, so an
        // unexpanded author is not a bundle with one field missing — it is a read
        // that cannot answer the question the read exists to answer.
        if (!authorHandle) {
          throw new Error(`X returned post ${tweetId} without an expanded author; cannot verify who wrote it.`)
        }
        if (!source.created_at) {
          throw new Error(`X returned post ${tweetId} without created_at; nothing to anchor the reading to.`)
        }

        const related: RelatedPost[] = []
        for (const reference of source.referenced_tweets ?? []) {
          const kind = REFERENCE_KIND[reference.type]
          const tweet = referenced.get(reference.id)
          if (!kind || !tweet) continue
          const relatedAuthor = tweet.author_id ? users.get(tweet.author_id) : undefined
          // A related post we cannot fully attribute is left out rather than
          // shown to a model half-labelled. The source post is what matters.
          if (!relatedAuthor?.username || !tweet.created_at) continue
          related.push({
            kind,
            tweetId: tweet.id,
            text: fullText(tweet),
            authorHandle: relatedAuthor.username.toLowerCase(),
            postedAt: tweet.created_at,
          })
        }

        const bundle: PostContext = {
          tweetId,
          text: fullText(source),
          authorHandle,
          postedAt: source.created_at,
          related,
        }
        await ctx.runMutation(internal.postContexts.store, bundle)
        return bundle
      },
    )
  },
})
