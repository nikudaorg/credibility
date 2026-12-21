export type ConfirmationState = 'confirmed' | 'unconfirmed' | 'disputed' | 'awaiting-review'

export type ResolutionState =
  | 'unresolved'
  | 'criteria-met'
  | 'criteria-not-met'
  | 'inconclusive'

/**
 * Strength of the prediction's wording: how categorical or qualified the
 * statement's own language is, judged solely from explicit linguistic
 * features ("might," "probably," "will," "mark my words"). Never an
 * assessment of the author's actual confidence, beliefs, sincerity,
 * knowledge, or intent — and never aggregated into any author-level score.
 */
export type WordingStrength = 'highly-qualified' | 'qualified' | 'direct' | 'emphatic'

export const WORDING_STRENGTH_LABEL: Record<WordingStrength, string> = {
  'highly-qualified': 'Highly qualified',
  qualified: 'Qualified',
  direct: 'Direct',
  emphatic: 'Emphatic',
}

export interface EvidenceItem {
  title: string
  source: string
  /** Absent when a model search cited a source by name rather than link. */
  url?: string
  date: string
  /** How the item entered the record. */
  origin: 'submitted' | 'independent-search' | 'moderator'
}

/**
 * Which step in a case's life an entry records. Absent on entries written
 * before this existed, which read as 'administrative'.
 */
export type HistoryKind =
  | 'submission'
  | 'draft'
  | 'publication'
  | 'status'
  | 'review'
  | 'resolution'
  | 'author-comment'
  | 'administrative'

export interface HistoryLink {
  label: string
  url: string
}

export interface HistoryEvent {
  /** A full ISO instant on recent entries, a bare YYYY-MM-DD on older ones. */
  date: string
  title: string
  actor: 'System' | 'Moderator' | 'Author' | 'Submitter'
  detail?: string
  kind?: HistoryKind
  /** Links the entry is itself the record of — the request on X, the procedure a run followed. */
  links?: HistoryLink[]
  protocolVersion?: string
  sealed?: boolean
}

/** Which published fields editorial review changed before publishing the draft. */
export type ReviewedField =
  | 'title'
  | 'interpretation'
  | 'criteria'
  | 'deadline'
  | 'wording-strength'

/**
 * One run of the published diff between the models' draft and what review
 * approved. `cut` marks a place where the draft had text that review removed;
 * it carries none of it, and never will — see convex/lib/diff.ts.
 */
export interface DiffSegment {
  kind: 'kept' | 'added' | 'cut'
  text?: string
}

export interface ReviewEdit {
  changed: ReviewedField[]
  reviewedAt: string
  titleDiff?: DiffSegment[]
  interpretationDiff?: DiffSegment[]
  criteriaDiff?: DiffSegment[][]
  deadlineFrom?: string
  wordingStrengthFrom?: WordingStrength
}

/** Whether this record can show the change itself, or only name the fields. */
export function hasDiff(edit: ReviewEdit): boolean {
  return Boolean(
    edit.titleDiff ||
      edit.interpretationDiff ||
      edit.criteriaDiff ||
      edit.deadlineFrom ||
      edit.wordingStrengthFrom,
  )
}

/** The resolution's own two fields. */
export type ResolvedField = 'outcome' | 'basis'

export interface ResolutionEdit {
  changed: ResolvedField[]
  decidedAt: string
  basisDiff?: DiffSegment[]
  outcomeFrom?: 'criteria-met' | 'criteria-not-met' | 'inconclusive' | 'not-yet-resolvable'
}

export const RESOLVED_FIELD_LABEL: Record<ResolvedField, string> = {
  outcome: 'the outcome',
  basis: 'the stated basis',
}

/** How a panel verdict reads on the page, including the one that is not a resolution state. */
export const VERDICT_LABEL: Record<string, string> = {
  'criteria-met': 'Criteria met',
  'criteria-not-met': 'Criteria not met',
  inconclusive: 'Inconclusive',
  'not-yet-resolvable': 'Not yet resolvable',
}

export function hasResolutionDiff(edit: ResolutionEdit): boolean {
  return Boolean(edit.basisDiff || edit.outcomeFrom)
}

export const REVIEWED_FIELD_LABEL: Record<ReviewedField, string> = {
  title: 'the summary line',
  interpretation: 'the interpretation',
  criteria: 'the resolution criteria',
  deadline: 'the deadline',
  'wording-strength': 'the strength of wording',
}

export interface AuthorComment {
  author: string
  handle: string
  date: string
  text: string
}

/** Shape of a case record as returned by the Convex queries. */
/** A published interpretation that a later review replaced. */
export interface CaseRevision {
  date: string
  interpretation: string
  criteria: string[]
  deadline?: string
  wordingStrength?: WordingStrength
  supersededBecause: string
}

export interface Case {
  caseId: string
  account: string
  /** Short editorial summary of the interpreted prediction. Placeholder until review approves. */
  title: string
  sourceUrl: string
  sourceDate: string
  submittedAt: string
  publishedAt?: string
  /** The formulation, in the protocol's canonical form. Absent until human review approves it. */
  interpretation?: string
  criteria?: string[]
  /**
   * The prediction's own deadline: the date by which the statement, as
   * interpreted, said the event would occur. Fixed when the case is published
   * and never moved afterwards. It is not a gate on resolution — a case can
   * resolve earlier when the evidence is already conclusive, and later when
   * the figure that settles a pre-deadline event publishes afterwards.
   */
  deadline?: string
  /** When the case is next scheduled to be looked at. Not part of the prediction. */
  reviewDate?: string
  wordingStrength?: WordingStrength
  confirmation: ConfirmationState
  /**
   * The case was reviewed and closed: a person read the statement and found no
   * prediction in it to record, with this as their stated basis.
   *
   * Terminal, and the reason it is a field rather than a `confirmation` state
   * is that a closed case must keep being treated as unpublished — nothing
   * about it was ever approved. Its presence is what separates "someone looked
   * and there is nothing here" from "nobody has looked yet," which otherwise
   * read identically.
   */
  closure?: { date: string; basis: string }
  resolution?: ResolutionState
  resolutionDate?: string
  resolutionBasis?: string
  supportingEvidence?: EvidenceItem[]
  contradictoryEvidence?: EvidenceItem[]
  authorComment?: AuthorComment
  /**
   * Interpretations that were published and later superseded, kept verbatim so
   * that "never silently rewritten" is checkable from outside rather than
   * merely asserted.
   */
  revisions?: CaseRevision[]
  /**
   * Which models researched the approved interpretation, which one reconciled
   * them, and whether any of them actually had live search.
   */
  draftMeta?: { models: string[]; aggregatedBy: string; searchUsed?: boolean }
  /**
   * What editorial review did to the models' draft before publishing it. An
   * empty `changed` list means it was published as drafted — which is a
   * different statement from the field being absent, where the case predates
   * this being recorded at all.
   */
  reviewEdit?: ReviewEdit
  /** What the moderator changed in the panel's proposed resolution. */
  resolutionEdit?: ResolutionEdit
  history: HistoryEvent[]
  protocolVersion: string
}

export interface Account {
  handle: string
  name: string
  verified: boolean
  participation: 'participating' | 'opted-out'
}
