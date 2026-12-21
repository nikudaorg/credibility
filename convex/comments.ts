import { ConvexError, v } from 'convex/values'
import { mutation } from './_generated/server'
import { getAuthedUser, normalizeHandle } from './lib/auth'
import { CURRENT_PROTOCOL_VERSION, nowIso } from './lib/cases'
import { appendHistory } from './lib/observe'

/**
 * Set, revise, or withdraw the official author comment on a case. The caller
 * must be signed in as the account the case concerns (matched by handle — the
 * stand-in for full account-control verification).
 *
 * One comment per case, and it is the author's own speech rather than part of
 * our findings about them: they can change it and they can take it down.
 * Empty text withdraws it — which is why this sets rather than adds. A
 * mutation named `add` that also deletes is one whose name will mislead
 * somebody later.
 *
 * A withdrawal is not the archive rewriting itself. What the archive asserts —
 * the interpretation, the criteria, the resolution — is untouched by any of
 * this, and the history keeps more than the fact that something happened: each
 * entry carries the full text of the version it introduced, so every comment
 * the author ever published here stays permanently reconstructible from the
 * history alone, even after a revision or a withdrawal replaces it on the page.
 */
export const setAuthorComment = mutation({
  args: {
    caseId: v.string(),
    /** Empty or whitespace-only withdraws the comment. */
    text: v.string(),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const user = await getAuthedUser(ctx)
    const text = args.text.trim()
    if (text.length > 2000) {
      throw new ConvexError({
        code: 'INVALID_COMMENT',
        message: 'A comment can be at most 2000 characters.',
      })
    }
    const record = await ctx.db
      .query('cases')
      .withIndex('by_caseId', (q) => q.eq('caseId', args.caseId))
      .unique()
    // Suppressed reads as nonexistent, for the reason spelled out in
    // authors.ts's requireAuthor: a distinct "not the author" refusal here
    // would let any signed-in user walk the dense case-id counter and sort
    // the suppressed cases out of it, unmetered.
    if (!record || record.suppressed) {
      throw new ConvexError({ code: 'NOT_FOUND', message: `No case ${args.caseId}.` })
    }
    if (user.handle !== normalizeHandle(record.account)) {
      throw new ConvexError({
        code: 'NOT_THE_AUTHOR',
        message: 'Only the author of the statement can comment officially on this case.',
      })
    }

    const existing = record.authorComment
    // Neither withdrawing something that was never there nor re-saving
    // identical text is an event worth a history entry.
    if (!existing && text.length === 0) return null
    if (existing?.text === text) return null

    const today = new Date().toISOString().slice(0, 10)
    // The current comment is mutable; the history is not. Each entry snapshots
    // the full text of the version it introduced — the 2000-character cap
    // above is what guarantees a whole comment fits in one history detail —
    // so the sequence of what the author said, and when, reads back out of
    // the history without needing anything that can later be overwritten.
    const entry =
      text.length === 0
        ? {
            title: 'Official author comment withdrawn',
            detail:
              'The author took their official comment down. Every version they published remains in this history.',
          }
        : existing
          ? {
              title: 'Official author comment revised',
              detail: `The author revised their official comment; earlier versions remain in this history. It now reads: ${text}`,
            }
          : {
              title: 'Official author comment published',
              detail: `The author published their official comment on this case. It reads: ${text}`,
            }
    await ctx.db.patch(record._id, {
      authorComment:
        text.length === 0
          ? undefined
          : { author: user.name, handle: user.handle, date: today, text },
      history: await appendHistory(ctx, record.caseId, record.history, {
        date: nowIso(),
        ...entry,
        actor: 'Author' as const,
        kind: 'author-comment' as const,
        protocolVersion: CURRENT_PROTOCOL_VERSION,
        sealed: true,
      }),
    })
    return null
  },
})
