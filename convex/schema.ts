import { defineSchema, defineTable } from 'convex/server'
import { v } from 'convex/values'

export const confirmationState = v.union(
  v.literal('confirmed'),
  v.literal('unconfirmed'),
  v.literal('disputed'),
  v.literal('awaiting-review'),
)

export const resolutionState = v.union(
  v.literal('unresolved'),
  v.literal('criteria-met'),
  v.literal('criteria-not-met'),
  v.literal('inconclusive'),
)

/**
 * How categorical or qualified the prediction's wording is, judged solely
 * from explicit linguistic features of the statement ("might," "probably,"
 * "will," "mark my words"). Deliberately categorical, not a numeric score:
 * it never assesses the author's actual confidence, beliefs, or intent, and
 * is never aggregated into any author-level figure.
 */
export const wordingStrength = v.union(
  v.literal('highly-qualified'),
  v.literal('qualified'),
  v.literal('direct'),
  v.literal('emphatic'),
)

export const evidenceItem = v.object({
  title: v.string(),
  source: v.string(),
  /** Absent when the model's search cited a source by name rather than link. */
  url: v.optional(v.string()),
  date: v.string(),
  /** How the item entered the record. */
  origin: v.union(
    v.literal('submitted'),
    v.literal('independent-search'),
    v.literal('moderator'),
  ),
})

/**
 * What kind of step in the case's life an entry records.
 *
 * It is not decoration. The timeline shows one node per entry, and two
 * decisions depend on this field rather than on parsing titles: an
 * 'author-comment' entry is kept in the log but left off the timeline (the
 * comment's own revisions are the author's speech, not a change in the
 * record's state, and a thread of them buries the steps that are), while the
 * rest are drawn with a mark that says which stage they belong to.
 */
export const historyKind = v.union(
  v.literal('submission'),
  v.literal('draft'),
  v.literal('publication'),
  v.literal('status'),
  v.literal('review'),
  v.literal('resolution'),
  v.literal('author-comment'),
  v.literal('administrative'),
)

export const historyEvent = v.object({
  /** When it happened, as a full ISO 8601 instant. */
  date: v.string(),
  title: v.string(),
  actor: v.union(
    v.literal('System'),
    v.literal('Moderator'),
    v.literal('Author'),
    v.literal('Submitter'),
  ),
  detail: v.string(),
  kind: historyKind,
  /**
   * Links the entry itself is the record of — the post on X that asked for a
   * review, the procedure a model run followed. Public, like the rest of the
   * entry.
   */
  links: v.optional(v.array(v.object({ label: v.string(), url: v.string() }))),
  /** Which version of the rules this step happened under. */
  protocolVersion: v.string(),
  /** True where the actor proved who they were by signing in as the account. */
  sealed: v.boolean(),
})

export const authorComment = v.object({
  author: v.string(),
  handle: v.string(),
  date: v.string(),
  text: v.string(),
})

/* ---------------------------------------------------------------------------
   The review panel.

   Two researchers on different providers investigate independently, then a
   stronger synthesizer reconciles them. All of it is reviewer-only: none of
   these shapes is ever read by a public query. They are stored because a
   reviewer needs to see *why* a recommendation was made — including where the
   two researchers disagreed — and because none of it can be reconstructed
   after the fact.
--------------------------------------------------------------------------- */

export const panelRole = v.union(
  v.literal('researcher'),
  v.literal('synthesizer'),
  v.literal('triage'),
)

/**
 * What one model call cost and what it actually did. `searchUsed` is the
 * disclosure the protocol requires: whether the run really had live search or
 * fell back on model knowledge.
 */
export const modelUsage = v.object({
  model: v.string(),
  role: panelRole,
  inputTokens: v.number(),
  outputTokens: v.number(),
  webSearches: v.number(),
  xSearches: v.number(),
  searchUsed: v.boolean(),
  costUsd: v.number(),
})

export const classification = v.union(v.literal('prediction'), v.literal('no-prediction'))

/** One researcher's independent reading of the statement. */
export const interpretationReport = v.object({
  model: v.string(),
  classification,
  /** Concise reasoning for the reading. Always present, either way. */
  reasoning: v.string(),
  title: v.optional(v.string()),
  interpretation: v.optional(v.string()),
  criteria: v.array(v.string()),
  deadline: v.optional(v.string()),
  wordingStrength: v.optional(wordingStrength),
  /** Contextual facts that materially changed the reading, or "" if none did. */
  contextUsed: v.string(),
  /** Posts and pages the reading rests on. */
  sources: v.array(v.string()),
  /** Ambiguities the researcher could not settle, stated rather than hidden. */
  ambiguities: v.string(),
  searchUsed: v.boolean(),
})

/**
 * The synthesizer's reconciliation. Where the two researchers differed and
 * how that was settled belongs in `reasoning` — the synthesizer's output
 * schema asks for it there, one disagreement at a time. A parallel
 * `disagreements: string[]` used to carry the same information in a second
 * shape, and on the fallback paths it was computed by comparing
 * classifications alone, so a split on the deadline or the criteria recorded
 * nothing at all.
 */
export const interpretationSynthesis = v.object({
  model: v.string(),
  classification,
  reasoning: v.string(),
  searchUsed: v.boolean(),
})

/**
 * A resolution verdict as the panel states it. `not-yet-resolvable` is
 * distinct from `inconclusive`: inconclusive is a real, final outcome (public
 * information cannot settle it, or the result landed inside a disclosed
 * tolerance band), while not-yet-resolvable means the resolving information
 * does not exist yet.
 */
export const resolutionVerdict = v.union(
  v.literal('criteria-met'),
  v.literal('criteria-not-met'),
  v.literal('inconclusive'),
  v.literal('not-yet-resolvable'),
)

export const resolutionReport = v.object({
  model: v.string(),
  verdict: resolutionVerdict,
  supportingSources: v.array(v.string()),
  contradictorySources: v.array(v.string()),
  /**
   * Whether the sources are genuinely independent or several restatements of
   * one underlying report. Source count is not evidential weight.
   */
  independentSupport: v.string(),
  sourceQuality: v.string(),
  uncertainty: v.string(),
  unresolvedIssues: v.string(),
  /**
   * Only for not-yet-resolvable, and only when a *specific* publication is
   * expected: a scheduled statistic, a pending official result. Absent means
   * there is no identifiable moment to wait for, which is what turns a
   * post-deadline case into a decision rather than another postponement.
   */
  expectedResolvingInfo: v.optional(v.object({ date: v.string(), what: v.string() })),
  reasoning: v.string(),
  searchUsed: v.boolean(),
})

export const resolutionSynthesisRecord = v.object({
  model: v.string(),
  verdict: resolutionVerdict,
  reasoning: v.string(),
  /**
   * When the panel proposes looking again later. This moves the *review*
   * date only — never the case's deadline, which is fixed at publication and
   * is part of the prediction itself.
   */
  proposedReviewDate: v.optional(v.string()),
  proposedReviewReason: v.optional(v.string()),
  searchUsed: v.boolean(),
})

/* ---------------------------------------------------------------------------
   The procedure a run followed.

   The one part of a panel run that *is* published (procedure.ts) — and it is
   published as a program, not a transcript. Every call the run makes, in
   order, with the instructions each is given, the schema each answer must
   satisfy and the tools each holds, and with every value the run happened to
   be handed left as a named parameter rather than filled in.

   See lib/procedure.ts for why that line falls where it does. In short: the
   part a reader cannot otherwise check is what the models were told to do,
   and every value that would fill a parameter is either already on the case
   page, or is an unreviewed answer that must not appear on one, or is a third
   party's post that should stay on X where its author can still reach it.

   Steps that never ran are recorded too, with the reason. A pipeline that
   silently omits its skipped stages reads as though it always runs in full.
--------------------------------------------------------------------------- */

export const procedureStepStatus = v.union(
  v.literal('ran'),
  v.literal('skipped'),
  v.literal('failed'),
)

export const procedureStep = v.object({
  /** Position in the call graph, from 1. */
  order: v.number(),
  /** What this call was, in the run's own terms — "Researcher A", "Synthesizer". */
  label: v.string(),
  role: panelRole,
  model: v.string(),
  /** One entry per `{{name}}` the prompts below refer to, with what fills it. */
  parameters: v.array(v.object({ name: v.string(), description: v.string() })),
  systemPrompt: v.string(),
  /** The user message as a template: parameter references, never their values. */
  userPrompt: v.string(),
  /** The JSON Schema the provider enforced on the output, serialized. */
  outputSchema: v.string(),
  /** Server-side tools offered to the call, e.g. 'web_search'. */
  tools: v.array(v.string()),
  status: procedureStepStatus,
  /** Why a step was skipped or failed. Never the model's answer. */
  note: v.optional(v.string()),
})

/**
 * One panel run, kept out of the `cases` row deliberately: it must survive
 * approval (so the acceptance and edit rates stay measurable) without ever
 * being reachable from a public query. `outcome` is what the human did with
 * the recommendation, which is the only measure of whether the panel is any
 * good.
 */
export const panelRunFields = {
  caseId: v.string(),
  kind: v.union(v.literal('interpretation'), v.literal('resolution')),
  requestId: v.optional(v.id('resolutionRequests')),
  ranAt: v.string(),
  interpretationReports: v.optional(v.array(interpretationReport)),
  interpretationSynthesis: v.optional(interpretationSynthesis),
  resolutionReports: v.optional(v.array(resolutionReport)),
  resolutionSynthesis: v.optional(resolutionSynthesisRecord),
  /** The published method: every call this run made, prompts included, answers excluded. */
  procedure: v.array(procedureStep),
  usage: v.array(modelUsage),
  costUsd: v.number(),
  outcome: v.union(
    v.literal('pending'),
    v.literal('approved-verbatim'),
    v.literal('approved-edited'),
    v.literal('declined'),
    v.literal('withdrawn'),
    v.literal('no-prediction-confirmed'),
  ),
  /** When the moderator settled it. Absent while `outcome` is still 'pending'. */
  outcomeAt: v.optional(v.string()),
}

/** A stored panel run as a moderator surface returns it, document fields included. */
export const panelRunDoc = v.object({
  _id: v.id('panelRuns'),
  _creationTime: v.number(),
  ...panelRunFields,
})

/**
 * Which published fields the reviewer changed on the way through, named one
 * by one.
 *
 * The draft itself stays unpublished — it is unreviewed model output, and
 * publishing it would put a reading nobody approved on a public page. But
 * whether it was changed, and where, costs nothing to disclose and is the
 * only thing that distinguishes an approval from a rubber stamp from the
 * outside. So the parts are recorded even though the before-and-after is not.
 */
export const reviewedField = v.union(
  v.literal('title'),
  v.literal('interpretation'),
  v.literal('criteria'),
  v.literal('deadline'),
  v.literal('wording-strength'),
)

/**
 * One run of the published diff. `cut` carries no text by construction — see
 * lib/diff.ts, which is where the guarantee is enforced.
 */
export const diffSegment = v.object({
  kind: v.union(v.literal('kept'), v.literal('added'), v.literal('cut')),
  text: v.optional(v.string()),
})

export const reviewEditRecord = v.object({
  /** Empty when the reviewer published the draft as written. */
  changed: v.array(reviewedField),
  reviewedAt: v.string(),
  /**
   * The change itself, for the three fields that are prose: the published
   * text marked up with what review added, and a marker wherever it cut. The
   * removed words are not here and are not anywhere public.
   *
   * Absent on cases approved before diffs were recorded, which is why the
   * `changed` list above survives rather than being replaced by these: it is
   * what those cases can still say.
   */
  titleDiff: v.optional(v.array(diffSegment)),
  interpretationDiff: v.optional(v.array(diffSegment)),
  /** One entry per published criterion, then one bare cut per dropped one. */
  criteriaDiff: v.optional(v.array(v.array(diffSegment))),
  /**
   * The draft's own deadline and wording strength, shown in full where they
   * were changed.
   *
   * These are published where the prose is not, and the difference is not
   * arbitrary. What the review gate protects against is an unreviewed reading
   * of what a person said reaching a public page. A date and a four-value
   * classification are not a reading — they are parameters of one, and naming
   * the one the models proposed alongside the one a person substituted is a
   * disclosure about our own procedure rather than a publication about the
   * author.
   */
  deadlineFrom: v.optional(v.string()),
  wordingStrengthFrom: v.optional(wordingStrength),
})

/**
 * The same disclosure, for the resolution.
 *
 * A resolution has the same shape of problem as an interpretation: a panel
 * proposes an outcome and the reasoning for it, and a person decides. So it
 * gets the same treatment — the basis as published, marked with what the
 * moderator added and where they cut, and the panel's own proposed verdict
 * named where it differs from the one recorded.
 *
 * The verdict is published on both sides, like the deadline and the wording
 * class. It is the sharpest of the three: "the panel proposed criteria not
 * met; a person recorded criteria met" is exactly the disagreement a reader
 * has no other way to see, and withholding it would leave the panel looking
 * like a rubber stamp for the moderator or the reverse, with no way to tell.
 */
export const resolvedField = v.union(v.literal('outcome'), v.literal('basis'))

export const resolutionEditRecord = v.object({
  /** Empty when the moderator recorded the panel's proposal unchanged. */
  changed: v.array(resolvedField),
  decidedAt: v.string(),
  /** The published basis, marked up. The panel's own reasoning is not here. */
  basisDiff: v.optional(v.array(diffSegment)),
  /** What the panel proposed, where that differs from what was recorded. */
  outcomeFrom: v.optional(resolutionVerdict),
})

/** Which models produced an interpretation, and which one reconciled them. */
export const draftMetaRecord = v.object({
  models: v.array(v.string()),
  aggregatedBy: v.string(),
  /** Whether any contributing model actually had live search. */
  searchUsed: v.optional(v.boolean()),
})

export const draftRecord = v.object({
  title: v.string(),
  interpretation: v.string(),
  criteria: v.array(v.string()),
  deadline: v.optional(v.string()),
  wordingStrength: v.optional(wordingStrength),
  draftMeta: draftMetaRecord,
})

/**
 * A panel run that found nothing recordable, held so the case stays in the
 * queue with the finding visible. The explanation is the panel's own words:
 * an enum of reasons was tried and removed, because `explanation` already
 * carried the reason in a form a reviewer actually reads, and the codes only
 * added four places to keep in sync.
 */
export const noPredictionRecord = v.object({
  explanation: v.string(),
  models: v.array(v.string()),
})

/**
 * Post content the application fetched once and shares with every model.
 *
 * Distinct from a search cache, which this deliberately is not: search
 * results are meant to differ between the two researchers, because
 * independent research paths are the point. Exact post text is the opposite —
 * it is the same material for everyone, so fetching it repeatedly would buy
 * nothing and cost a billable X read each time.
 *
 * One read per case covers the source post plus whatever it references, so
 * this is also where the *real* post date comes from; before it existed the
 * case recorded the submission date instead, which is not the date the
 * interpretation is supposed to be anchored to.
 *
 * Only successful reads are stored. There is no `available: false` row: a
 * failed or skipped read used to be cached as a result, which meant one X
 * outage was remembered for the life of the case and every later run reused
 * it. Failures now throw and nothing is written, so a rerun genuinely retries.
 */
export const postContextFields = {
  tweetId: v.string(),
  text: v.string(),
  authorHandle: v.string(),
  /** The post's own timestamp, ISO 8601. The anchor for interpretation context. */
  postedAt: v.string(),
  /** The immediate parent and/or quoted post, from the same single read. */
  related: v.array(
    v.object({
      kind: v.union(v.literal('replied-to'), v.literal('quoted'), v.literal('reposted')),
      tweetId: v.string(),
      text: v.string(),
      authorHandle: v.string(),
      postedAt: v.string(),
    }),
  ),
}

export const caseFields = {
  caseId: v.string(),
  account: v.string(),
  title: v.string(),
  sourceUrl: v.string(),
  /** Dedup key: lowercased host (x.com/twitter.com unified), stripped of query/fragment/trailing slash. */
  normalizedSourceUrl: v.string(),
  sourceDate: v.string(),
  submittedAt: v.string(),
  publishedAt: v.optional(v.string()),
  /**
   * The AI-prepared draft, held for editorial review. Strictly internal:
   * public queries never expose it, and its content reaches the public case
   * fields below only through a moderator's explicit approval (admin.ts).
   * The panel's full working — both researcher reports and the synthesis —
   * lives in `panelRuns`, keyed by caseId.
   */
  draft: v.optional(draftRecord),
  /**
   * A panel run that found nothing recordable. Held here rather than dropped
   * so the case stays in the review queue with the reason visible — a
   * no-prediction finding is a result to check, not an absence.
   */
  noPrediction: v.optional(noPredictionRecord),
  /**
   * The panel run currently in flight, as the scheduler's own job id.
   *
   * Deliberately the id rather than a boolean: the run takes minutes, and the
   * queue has to say so while it happens. A flag would have to be cleared by
   * the very action that might be what died, so a crashed run would leave the
   * case reading "running" forever. The id lets the queue read the true state
   * — queued, running, failed, with the error — off `_scheduled_functions`,
   * which the scheduler maintains whether or not our code gets to finish.
   *
   * Internal: stripped from the public shape in cases.ts.
   */
  panelJob: v.optional(v.id('_scheduled_functions')),
  /**
   * The terminal "there is no prediction here to record" decision, in the
   * moderator's own words.
   *
   * Public, and it has to be. Without it a closed case is indistinguishable
   * from one nobody has looked at yet — both read "under review" forever —
   * and that distinction is the thing the review queue exists to produce. The
   * basis is published for the same reason a resolution's is: a terminal
   * decision with no stated reason is an assertion, not a record.
   *
   * `confirmation` stays 'awaiting-review' on a closed case rather than
   * gaining a state of its own. That is not laziness: 'awaiting-review' is
   * what makes cases.ts withhold every substantive field, and a closed case
   * must keep that protection — it is closed precisely because nothing about
   * it was ever approved for publication.
   */
  closure: v.optional(v.object({ date: v.string(), basis: v.string() })),
  /** The formulation, in the protocol's canonical form. Absent until human review approves it. */
  interpretation: v.optional(v.string()),
  criteria: v.optional(v.array(v.string())),
  /**
   * The prediction's own deadline: the date by which the statement, as
   * interpreted, said the event would occur. Fixed when the case is published
   * and never moved afterwards — moving it would retroactively widen the
   * window the author was held to. It is not a gate on resolution in either
   * direction: a case can resolve earlier if the evidence is already
   * conclusive, and later if the figure that settles a pre-deadline event is
   * only published afterwards. See `reviewDate` for scheduling.
   */
  deadline: v.optional(v.string()),
  /**
   * When to look at this case again — a staleness control, not part of the
   * prediction. The panel proposes it (close intervals for near-term
   * predictions, wider ones for long-dated), a moderator can override it, and
   * it is the only date an extension ever moves.
   */
  reviewDate: v.optional(v.string()),
  /**
   * When the panel must read this post again because the author could still
   * be changing what it claims: the instant the clarification window closes
   * (the post's own timestamp plus seven days), set only while a panel run
   * has happened before that instant.
   *
   * An ISO instant rather than a date, and cleared once acted on, so the
   * rerun happens once and no earlier than the window it is waiting for.
   * Internal bookkeeping: stripped from the public shape in cases.ts, like
   * `panelJob`.
   */
  clarificationReviewDue: v.optional(v.string()),
  wordingStrength: v.optional(wordingStrength),
  confirmation: confirmationState,
  resolution: v.optional(resolutionState),
  resolutionDate: v.optional(v.string()),
  resolutionBasis: v.optional(v.string()),
  supportingEvidence: v.optional(v.array(evidenceItem)),
  contradictoryEvidence: v.optional(v.array(evidenceItem)),
  authorComment: v.optional(authorComment),
  /**
   * Interpretations that were published and later superseded, kept verbatim.
   * A published record is never silently rewritten: when a re-review changes
   * the reading, the previous one stays here with the reason it was replaced.
   */
  revisions: v.optional(
    v.array(
      v.object({
        date: v.string(),
        interpretation: v.string(),
        criteria: v.array(v.string()),
        deadline: v.optional(v.string()),
        wordingStrength: v.optional(wordingStrength),
        supersededBecause: v.string(),
      }),
    ),
  ),
  /** Which models produced the current interpretation, and which one synthesized. */
  draftMeta: v.optional(draftMetaRecord),
  /**
   * What editorial review did to that draft before publishing it: nothing, or
   * these named parts. Public — see reviewEditRecord.
   */
  reviewEdit: v.optional(reviewEditRecord),
  /** What the moderator changed in the panel's proposed resolution. Public. */
  resolutionEdit: v.optional(resolutionEditRecord),
  /**
   * We have not confirmed that the account named here wrote the source post.
   * The account comes from the submitted link's path, which proves nothing,
   * so the case stays out of public view until either the post is read and
   * the author matches, or a moderator approves the case.
   *
   * Cases opened by the bot are exempt: their link is built from an
   * HMAC-verified X delivery, so the author is known at that point.
   */
  awaitingAttribution: v.boolean(),
  /** Removed from public view (author opt-out, X compliance, or a moderator). */
  suppressed: v.boolean(),
  /** Why it was suppressed — restoration rules differ (a moderator's own takedown is reversible here; opt-out is restorable on review; compliance is not while the source stays gone; misattributed means the post was not written by the account named, and only a moderator who establishes otherwise should restore it). */
  suppressedReason: v.optional(
    v.union(
      v.literal('moderator'),
      v.literal('opt-out'),
      v.literal('compliance'),
      v.literal('misattributed'),
    ),
  ),
  /** The author opted back in and asked for restoration; a moderator must approve it (the rules — restoration is never automatic). */
  restoreRequested: v.boolean(),
  history: v.array(historyEvent),
  protocolVersion: v.string(),
}

export const accountFields = {
  handle: v.string(),
  name: v.string(),
  verified: v.boolean(),
  participation: v.union(v.literal('participating'), v.literal('opted-out')),

  /** Numeric X user ID, resolved lazily and cached for the compliance check. */
  xUserId: v.optional(v.string()),
}

/**
 * Opt-out-from-evaluation requires identity verification, but not by a
 * moderator taking a requester's word for it: a moderator issues a link
 * scoped to one handle (the rules §7), and only signing in as that exact X
 * account and following it actually opts the account out. Single-use,
 * time-limited.
 */
export const optOutLinkFields = {
  token: v.string(),
  handle: v.string(),
  /** Which moderator issued it. */
  createdBy: v.string(),
  expiresAt: v.string(),
  usedAt: v.optional(v.string()),
  usedBy: v.optional(v.string()),
}

/**
 * X's platform rules for automated accounts require letting anyone opt out
 * of receiving automated replies/mentions from the bot — this is entirely
 * separate from opting an account out of evaluation (optOutLinkFields
 * above). Self-service, universal: any signed-in X user can toggle it for
 * themselves, whether or not they've ever been the subject of a case.
 * Presence of a row means opted out; there's no participation enum to keep
 * in sync, since the default (no row) is simply "hasn't opted out."
 */
export const botOptOutFields = {
  handle: v.string(),
}

/**
 * Accounts we refuse to act on at all. Keyed by numeric X user ID rather
 * than handle, because a handle can be changed and a block that a rename
 * defeats is not a block. The handle is stored alongside purely so the table
 * is readable.
 */
export const xBlockedUserFields = {
  xUserId: v.string(),
  handle: v.string(),
  reason: v.string(),
}

/**
 * Mentions already handled, so a redelivery is not processed twice.
 *
 * X retries a webhook it believes failed, and the delivery is billed per
 * event either way — so without this, one retried mention could open a
 * second case or draw a second reply. Keyed by the mention's own tweet ID.
 *
 * Read for a second purpose it happens to serve exactly: it is the record of
 * which posts contain the bot's handle. X copies that handle into the text
 * of every reply beneath such a post, so submissions.addressedToBot looks
 * the replied-to post up here to tell a handle its author typed from one X
 * carried down. That is why mentions replying to nothing are written here
 * too, though nothing dedupes them.
 */
export const xMentionSeenFields = {
  tweetId: v.string(),
}

/**
 * One reply per (mentioner, post being replied to) per window.
 *
 * Distinct from xMentionsSeen, which stops the *same* tweet being handled
 * twice: this stops someone posting many *different* tweets at the same
 * source post and drawing a paid reply for each. Rate limiting alone did not
 * cover that — it refused the case but still answered, so a refusal cost the
 * same as an acceptance.
 */
/**
 * One in-flight OAuth 2.0 authorization, between the redirect out to X and
 * the code coming back.
 *
 * Exists because PKCE spans two separate HTTP requests: the verifier is
 * invented when we send the browser to X and is needed again, unchanged, to
 * redeem the code X sends back. Convex HTTP actions share no memory between
 * requests, so it has to be written down somewhere, and `state` is what ties
 * the two halves together — it also defends the callback against a code
 * injected by someone who never went through the first half.
 *
 * Rows are consumed on use and are worthless afterwards; a verifier that was
 * never redeemed is dead weight rather than a live credential, since it is
 * only meaningful alongside a matching code from X.
 */
export const xOAuthPendingFields = {
  state: v.string(),
  codeVerifier: v.string(),
  /** Milliseconds, for the TTL sweep — a different instant from _creationTime's use. */
  createdAt: v.number(),
}

/**
 * The bot's OAuth 2.0 user-context token.
 *
 * Separate from the OAuth 1.0a credentials in the environment, and not a
 * replacement for them: the 1.0a pair still posts the reply, and this exists
 * because X classifies `post.mention.create` as a *private* event, which its
 * docs say requires OAuth 2.0 user consent — a distinction that only became
 * load-bearing when an OAuth1-created subscription was accepted, listed, and
 * then never delivered anything.
 *
 * Keyed by `account` so the row is addressable and re-authorizing replaces
 * rather than accumulates. Access tokens are short-lived (X issues two
 * hours), so `refreshToken` is what makes this survivable for an unattended
 * bot — which is why the flow requests `offline.access`.
 */
export const xOAuthTokenFields = {
  /** The X handle this token speaks for, normalized lowercase. */
  account: v.string(),
  accessToken: v.string(),
  refreshToken: v.optional(v.string()),
  /** Epoch ms. Refresh before this rather than after a 401. */
  expiresAt: v.number(),
}

export const xBotReplyFields = {
  submitterHandle: v.string(),
  /**
   * The source post's tweet ID. Always a real ID now: a mention that replies
   * to nothing never gets a reply, so it never records one. Rows written
   * before that change may still hold the old 'bare-mention' sentinel, which
   * is harmless — it simply keys a bucket nothing writes to any more.
   */
  sourceKey: v.string(),
  repliedAt: v.number(),
}

/**
 * The resolution procedure (the rules, §7), one row per resolution review.
 * A review opens on one of three triggers: someone submits evidence
 * ('evidence'), the case's scheduled review date arrives ('review'), or —
 * on rows created before review scheduling existed — the deadline passed
 * ('deadline').
 *
 * The cheap triage stage exists for cost, not judgement: it runs on
 * everything submitted, spam included, so it must be far cheaper than the
 * panel it gates, and it screens only for whether a submission is on topic
 * and points at something checkable. Whether the evidence actually settles
 * the case is the panel's question, not its own — the panel treats submitted
 * evidence as a lead to verify rather than as a fact, and researches
 * independently.
 */
export const resolutionRequestFields = {
  caseId: v.string(),
  submittedBy: v.string(),
  trigger: v.union(v.literal('evidence'), v.literal('review')),
  /** For scheduled rows: the review date this was opened for, so one date opens at most one review. */
  forReviewDate: v.optional(v.string()),
  proposedResolution: resolutionState,
  evidenceUrls: v.array(v.string()),
  explanation: v.string(),
  submittedAt: v.string(),
  status: v.union(
    v.literal('pending'),
    v.literal('reviewed'),
    v.literal('approved'),
    v.literal('rejected'),
    /** The moderator moved the next review date instead of resolving. */
    v.literal('rescheduled'),
  ),
  /** Cheap screening of the submitted material only. Absent on scheduled reviews — nothing was submitted. */
  triage: v.optional(
    v.object({
      /** Does the submission bear on this case at all? */
      onTopic: v.boolean(),
      /** Does it point at something checkable, rather than just asserting a conclusion? */
      checkable: v.boolean(),
      /** Already covered by evidence recorded on the case. */
      duplicate: v.boolean(),
      notes: v.string(),
      model: v.string(),
    }),
  ),
}

export default defineSchema({
  cases: defineTable(caseFields)
    .index('by_caseId', ['caseId'])
    .index('by_account', ['account'])
    .index('by_normalizedSourceUrl', ['normalizedSourceUrl'])
    // Scheduled reviews scan by date rather than reading every case.
    .index('by_reviewDate', ['reviewDate'])
    // Same for the sweep that reruns the panel once a clarification window
    // has closed.
    .index('by_clarificationReviewDue', ['clarificationReviewDue']),

  accounts: defineTable(accountFields).index('by_handle', ['handle']),

  users: defineTable({
    tokenIdentifier: v.string(),
    name: v.string(),
    handle: v.string(),
  }).index('by_token', ['tokenIdentifier']),

  counters: defineTable({
    name: v.string(),
    value: v.number(),
  }).index('by_name', ['name']),

  resolutionRequests: defineTable(resolutionRequestFields).index('by_caseId', ['caseId']),

  panelRuns: defineTable(panelRunFields)
    .index('by_caseId', ['caseId'])
    .index('by_requestId', ['requestId']),

  postContexts: defineTable(postContextFields).index('by_tweetId', ['tweetId']),

  optOutLinks: defineTable(optOutLinkFields).index('by_token', ['token']),

  botOptOuts: defineTable(botOptOutFields).index('by_handle', ['handle']),

  xBlockedUsers: defineTable(xBlockedUserFields).index('by_xUserId', ['xUserId']),

  xMentionsSeen: defineTable(xMentionSeenFields).index('by_tweetId', ['tweetId']),

  xBotReplies: defineTable(xBotReplyFields).index('by_submitter_and_source', [
    'submitterHandle',
    'sourceKey',
  ]),

  xOAuthPending: defineTable(xOAuthPendingFields).index('by_state', ['state']),

  xOAuthTokens: defineTable(xOAuthTokenFields).index('by_account', ['account']),

  /**
   * Model spend, one row per UTC day.
   *
   * Kept as a running total rather than summed from panelRuns on demand,
   * because the reader is a gate that runs before every panel: summing a
   * table that grows by a row per run would make the check itself the
   * expensive part, and would get slower exactly as the thing it guards
   * against got worse.
   */
  panelSpend: defineTable({
    /** UTC date, YYYY-MM-DD. */
    day: v.string(),
    costUsd: v.number(),
  }).index('by_day', ['day']),
})
