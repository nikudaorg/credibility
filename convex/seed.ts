import { internalMutation } from './_generated/server'
import { v } from 'convex/values'
import type { Infer } from 'convex/values'
import { normalizeSourceUrl } from './lib/cases'
import { publishableDiff, publishableListDiff } from './lib/diff'
import { interpretationProgram } from './interpretations'
import { resolutionProgram } from './resolutions'
import { accountFields, caseFields, panelRunFields, resolutionRequestFields } from './schema'

const caseValidator = v.object(caseFields)
const accountValidator = v.object(accountFields)
const resolutionRequestValidator = v.object(resolutionRequestFields)
const panelRunValidator = v.object(panelRunFields)
// normalizedSourceUrl is derived from sourceUrl at insert time below, so the
// seed data itself only needs to state the source URL once.
// The visibility flags are filled in at insert, not per record.
type CaseSeed = Omit<
  Infer<typeof caseValidator>,
  'normalizedSourceUrl' | 'awaitingAttribution' | 'suppressed' | 'restoreRequested'
>
type AccountSeed = Infer<typeof accountValidator>
type ResolutionRequestSeed = Infer<typeof resolutionRequestValidator>
type PanelRunSeed = Infer<typeof panelRunValidator>

/**
 * Example records for the design build. All accounts and statements are
 * fictional; together they exercise every confirmation and resolution
 * state, and the resolution-request pipeline.
 */
const accounts: AccountSeed[] = [
  {
    handle: 'whitfieldmacro',
    name: 'Dana Whitfield',
    verified: true,
    participation: 'participating',
  },
  {
    handle: 'renokafor',
    name: 'Ren Okafor',
    verified: false,
    participation: 'participating',
  },
  {
    handle: 'martailves',
    name: 'Marta Ilves',
    verified: true,
    participation: 'participating',
  },
  {
    handle: 'jpcorrigan',
    name: 'J. P. Corrigan',
    verified: false,
    participation: 'participating',
  },
]

const cases: CaseSeed[] = [
  {
    caseId: 'LC-2026-0141',
    account: 'whitfieldmacro',
    title: 'US core CPI inflation to fall below 2.0% before the end of 2026',
    sourceUrl: 'https://x.com/whitfieldmacro/status/1876543210987654',
    sourceDate: '2026-01-08',
    submittedAt: '2026-01-09',
    publishedAt: '2026-01-21',
    interpretation:
      'We interpret the statement as predicting that year-over-year US core CPI inflation, as published by the Bureau of Labor Statistics, will print below 2.0% in at least one monthly release dated on or before December 31, 2026.',
    criteria: [
      'Resolution source: the monthly Consumer Price Index release published by the US Bureau of Labor Statistics.',
      'The core CPI (all items less food and energy) year-over-year figure must be below 2.0% in at least one release covering a 2026 reference month.',
      'Subsequent revisions do not reverse a resolution once a qualifying print is published.',
    ],
    deadline: '2026-12-31',
    wordingStrength: 'qualified',
    confirmation: 'confirmed',
    resolution: 'unresolved',
    supportingEvidence: [],
    contradictoryEvidence: [],
    draftMeta: { models: ['claude-sonnet-5', 'grok-4.5'], aggregatedBy: 'claude-opus-5', searchUsed: true },
    reviewEdit: { changed: [], reviewedAt: '2026-01-21' },
    // Demo rows carry an explicit far-future review date. Without one the
    // scheduled-review backfill treats them as due immediately and spends a
    // real panel run on each — surprise spend on data that is illustrative.
    reviewDate: '2099-01-01',
    history: [
      {
        date: '2026-01-09T09:17:00.000Z',
        title: 'Submission received',
        kind: 'submission',
        actor: 'Submitter',
        detail: 'Submitted by tagging the bot beneath the source post. A case page was created the same day.',
        protocolVersion: 'v1.0',
        sealed: false,
      },
      {
        date: '2026-01-12T12:40:00.000Z',
        title: 'Review opened',
        kind: 'draft',
        actor: 'Moderator',
        detail: 'Three models independently assessed whether the statement is a falsifiable prediction and drafted the narrowest reasonable interpretation.',
        protocolVersion: 'v1.0',
        sealed: false,
      },
      {
        date: '2026-01-14T15:03:00.000Z',
        title: 'Author notified of proposed interpretation',
        kind: 'administrative',
        actor: 'System',
        detail: 'Notice delivered through a verified channel. The author can respond at any time.',
        protocolVersion: 'v1.0',
        sealed: false,
      },
      {
        date: '2026-01-19T09:26:00.000Z',
        title: 'Author confirmed the formulation',
        kind: 'status',
        actor: 'Author',
        detail: 'The confirmation is retained as part of the case history.',
        protocolVersion: 'v1.0',
        sealed: true,
      },
      {
        date: '2026-01-21T12:49:00.000Z',
        title: 'Interpretation published',
        detail: 'Review approved the drafted wording and published it.',
        kind: 'publication',
        actor: 'Moderator',
        protocolVersion: 'v1.0',
        sealed: false,
      },
      {
        date: '2026-07-10T15:12:00.000Z',
        title: 'Resolution review opened',
        kind: 'review',
        actor: 'Submitter',
        detail:
          'Evidence was submitted and goes to moderation. Nothing submitted is published automatically; a person reviews all material before any part of it becomes public.',
        protocolVersion: 'v1.0',
        sealed: false,
      },
    ],
    protocolVersion: 'v1.0',
  },
  {
    caseId: 'LC-2026-0087',
    account: 'renokafor',
    title: 'Arclight to operate autonomous delivery in three cities by July 2026',
    sourceUrl: 'https://x.com/renokafor/status/1871234509876543',
    sourceDate: '2025-11-30',
    submittedAt: '2025-12-02',
    publishedAt: '2025-12-16',
    interpretation:
      'We interpret the statement as predicting that Arclight Systems will operate a commercial autonomous delivery service, available to the public, in at least three distinct cities on or before July 1, 2026.',
    criteria: [
      'A city counts if members of the public can place and receive a delivery completed by an autonomous vehicle without a safety driver on board.',
      'Pilot programs restricted to employees or invited testers do not count.',
      'Resolution sources: company announcements corroborated by at least one independent report of public availability.',
    ],
    deadline: '2026-07-01',
    wordingStrength: 'direct',
    confirmation: 'unconfirmed',
    resolution: 'criteria-met',
    resolutionDate: '2026-05-14',
    resolutionBasis:
      'Public availability was verified in four cities before the deadline. The service met the stated criteria in Austin, Phoenix, Nashville, and Tucson, each corroborated by independent reporting and public booking availability.',
    // The moderator kept the panel's verdict and rewrote its reasoning: the
    // panel hedged on the fourth city, the moderator checked it and did not.
    resolutionEdit: {
      changed: ['basis'],
      decidedAt: '2026-05-14',
      basisDiff: publishableDiff(
        'Public availability was verified in three cities before the deadline. The service appears to meet the stated criteria in Austin, Nashville, and Tucson, though Tucson rests on a single trade report.',
        'Public availability was verified in four cities before the deadline. The service met the stated criteria in Austin, Phoenix, Nashville, and Tucson, each corroborated by independent reporting and public booking availability.',
      ),
    },
    supportingEvidence: [
      {
        title: 'Arclight opens public autonomous delivery in Nashville and Tucson',
        source: 'Transport Weekly',
        url: 'https://example.com/transport-weekly/arclight-nashville-tucson',
        date: '2026-05-09',
        origin: 'independent-search' as const,
      },
      {
        title: 'Arclight service availability map, archived capture',
        source: 'archive.org',
        url: 'https://example.com/archive/arclight-availability-2026-05-12',
        date: '2026-05-12',
        origin: 'independent-search' as const,
      },
    ],
    contradictoryEvidence: [
      {
        title: 'Phoenix rollout limited to daylight hours',
        source: 'Desert Ledger',
        url: 'https://example.com/desert-ledger/arclight-phoenix-hours',
        date: '2026-04-22',
        origin: 'independent-search' as const,
      },
    ],
    draftMeta: { models: ['claude-sonnet-5', 'grok-4.5'], aggregatedBy: 'claude-opus-5', searchUsed: true },
    reviewEdit: {
      changed: ['title', 'interpretation', 'criteria', 'deadline', 'wording-strength'],
      reviewedAt: '2025-12-16',
      // Built by the same functions approveDraft calls, from the draft below,
      // so the example shows what the mechanism really produces — including
      // that the draft's own words are nowhere in the result.
      titleDiff: publishableDiff(
        'Arclight to run autonomous delivery in three cities by June 2026',
        'Arclight to operate autonomous delivery in three cities by July 2026',
      ),
      interpretationDiff: publishableDiff(
        'We interpret the statement as predicting that Arclight will operate autonomous delivery in three cities by June 2026.',
        'We interpret the statement as predicting that Arclight Systems will operate a commercial autonomous delivery service, available to the public, in at least three distinct cities on or before July 1, 2026.',
      ),
      criteriaDiff: publishableListDiff(
        [
          'A city counts if members of the public can place and receive a delivery completed by an autonomous vehicle.',
          'Resolution sources: company announcements.',
          'Cities where the service launched after the deadline still count if announced before it.',
        ],
        [
          'A city counts if members of the public can place and receive a delivery completed by an autonomous vehicle without a safety driver on board.',
          'Pilot programs restricted to employees or invited testers do not count.',
          'Resolution sources: company announcements corroborated by at least one independent report of public availability.',
        ],
      ),
      deadlineFrom: '2026-06-30',
      wordingStrengthFrom: 'emphatic',
    },
    // Demo rows carry an explicit far-future review date. Without one the
    // scheduled-review backfill treats them as due immediately and spends a
    // real panel run on each — surprise spend on data that is illustrative.
    reviewDate: '2099-01-01',
    history: [
      {
        date: '2025-12-02T09:17:00.000Z',
        title: 'Submission received',
        kind: 'submission',
        actor: 'Submitter',
        detail: 'Submitted through the web form with a link to the source post.',
        protocolVersion: 'v1.0',
        sealed: false,
      },
      {
        date: '2025-12-05T12:40:00.000Z',
        title: 'Review opened',
        detail: 'A scheduled review date arrived and the panel was run again.',
        kind: 'draft',
        actor: 'Moderator',
        protocolVersion: 'v1.0',
        sealed: false,
      },
      {
        date: '2025-12-08T15:03:00.000Z',
        title: 'Author notified of proposed interpretation',
        kind: 'administrative',
        actor: 'System',
        detail: 'Notice and one reminder delivered. No response has arrived; the author can still respond at any time.',
        protocolVersion: 'v1.0',
        sealed: false,
      },
      {
        date: '2025-12-16T09:26:00.000Z',
        title: 'Published as unconfirmed interpretation',
        kind: 'publication',
        actor: 'Moderator',
        detail: 'The account holder did not adopt the formulation. The case is labeled accordingly.',
        protocolVersion: 'v1.0',
        sealed: false,
      },
      {
        date: '2026-05-14T12:49:00.000Z',
        title: 'Resolution approved: criteria met',
        kind: 'resolution',
        actor: 'Moderator',
        detail:
          'The submitted evidence and an independent evidence search both showed the published criteria were satisfied. Approved after human review.',
        protocolVersion: 'v1.0',
        sealed: false,
      },
    ],
    protocolVersion: 'v1.0',
  },
  {
    caseId: 'LC-2025-0912',
    account: 'martailves',
    title: 'EU grid-scale battery additions to exceed 20 GWh in 2025',
    sourceUrl: 'https://x.com/martailves/status/1841239876054321',
    sourceDate: '2025-03-14',
    submittedAt: '2025-03-15',
    publishedAt: '2025-04-01',
    interpretation:
      'We interpret the statement as predicting that newly commissioned grid-scale battery storage in the European Union will exceed 20 GWh of capacity during calendar year 2025, per the annual European Market Outlook for Battery Storage.',
    criteria: [
      'Resolution source: the annual European Market Outlook for Battery Storage, full-year 2025 edition.',
      '“Grid-scale” follows the report’s own definition; behind-the-meter and residential storage are excluded.',
      'If the named report is not published by June 30, 2026, the case falls back to the average of two named independent estimates.',
    ],
    deadline: '2025-12-31',
    wordingStrength: 'qualified',
    confirmation: 'disputed',
    resolution: 'criteria-not-met',
    resolutionDate: '2026-03-30',
    resolutionBasis:
      'The full-year 2025 edition of the resolution source reports 17.4 GWh of newly commissioned grid-scale capacity in the EU, below the 20 GWh threshold in the published interpretation.',
    supportingEvidence: [
      {
        title: 'European Market Outlook for Battery Storage, 2025 full-year edition',
        source: 'Named resolution source',
        url: 'https://example.com/emo-battery-storage-2025',
        date: '2026-03-18',
        origin: 'independent-search' as const,
      },
    ],
    contradictoryEvidence: [
      {
        title: 'Q4 surge briefly put additions on a 20 GWh annualized pace',
        source: 'Grid Intelligence Brief',
        url: 'https://example.com/grid-intel/q4-surge-2025',
        date: '2026-01-12',
        origin: 'independent-search' as const,
      },
    ],
    draftMeta: { models: ['claude-sonnet-5', 'grok-4.5'], aggregatedBy: 'claude-opus-5', searchUsed: true },
    reviewEdit: { changed: ['interpretation', 'deadline'], reviewedAt: '2025-04-01' },
    // Demo rows carry an explicit far-future review date. Without one the
    // scheduled-review backfill treats them as due immediately and spends a
    // real panel run on each — surprise spend on data that is illustrative.
    reviewDate: '2099-01-01',
    authorComment: {
      author: 'Marta Ilves',
      handle: 'martailves',
      date: '2026-03-31',
      text: 'I flagged that the fallback rule was too rigid, and I still think a different resolution source would have been fairer — but the record is accurate about what was published and how it resolved. My estimate was wrong on timing either way: the interconnection queue moved slower than I expected. I stand by the underlying trend.',
    },
    history: [
      {
        date: '2025-03-15T09:17:00.000Z',
        title: 'Submission received',
        detail: 'Someone asked for this statement to be recorded.',
        kind: 'submission',
        actor: 'Submitter',
        protocolVersion: 'v1.0',
        sealed: false,
      },
      {
        date: '2025-03-18T12:40:00.000Z',
        title: 'Review opened',
        detail: 'A scheduled review date arrived and the panel was run again.',
        kind: 'draft',
        actor: 'Moderator',
        protocolVersion: 'v1.0',
        sealed: false,
      },
      {
        date: '2025-03-20T15:03:00.000Z',
        title: 'Author notified of proposed interpretation',
        detail: 'The account was told a case naming it had been published.',
        kind: 'administrative',
        actor: 'System',
        protocolVersion: 'v1.0',
        sealed: false,
      },
      {
        date: '2025-03-24T09:26:00.000Z',
        title: 'Author rejected the interpretation',
        kind: 'status',
        actor: 'Author',
        detail:
          'The author states: “The named resolution source is not the one I’d have picked, and the fallback rule is too rigid.” This disagreement is recorded and shown on the case page; it does not by itself change the published interpretation, and it is not a request to remove the case.',
        protocolVersion: 'v1.0',
        sealed: true,
      },
      {
        date: '2025-04-01T12:49:00.000Z',
        title: 'Interpretation published',
        kind: 'publication',
        actor: 'Moderator',
        detail: 'Review considered the author’s objection and found no error in the drafted reading; the interpretation is published as originally drafted.',
        protocolVersion: 'v1.0',
        sealed: false,
      },
      {
        date: '2026-03-15T15:12:00.000Z',
        title: 'Resolution review opened',
        kind: 'review',
        actor: 'Submitter',
        detail:
          'Evidence was submitted and goes to moderation. Nothing submitted is published automatically; a person reviews all material before any part of it becomes public.',
        protocolVersion: 'v1.0',
        sealed: false,
      },
      {
        date: '2026-03-30T09:35:00.000Z',
        title: 'Resolution approved: criteria not met',
        kind: 'resolution',
        actor: 'Moderator',
        detail: 'The named resolution source reported 17.4 GWh, below the published 20 GWh threshold. Approved after review of the evidence and an independent search.',
        protocolVersion: 'v1.0',
        sealed: false,
      },
      {
        date: '2026-03-31T12:58:00.000Z',
        title: 'Official author comment published',
        detail: 'Published as the author’s own statement, not adopted as ours.',
        kind: 'author-comment',
        actor: 'Author',
        protocolVersion: 'v1.0',
        sealed: true,
      },
    ],
    protocolVersion: 'v1.0',
  },
  {
    caseId: 'LC-2026-0203',
    account: 'jpcorrigan',
    title: 'Statement under review',
    sourceUrl: 'https://x.com/jpcorrigan/status/1889012345678901',
    sourceDate: '2026-06-28',
    submittedAt: '2026-07-02',
    draft: {
      title: 'Average national polling error to exceed 3 points in the 2026 midterms',
      interpretation:
        'We interpret the statement as predicting that the average absolute error of national generic-ballot polling for the 2026 US midterm elections, as measured against the certified national popular vote for the US House, will exceed 3 percentage points.',
      criteria: [
        'Resolution source: the post-election polling-accuracy report of a named generic-ballot aggregator, to be fixed during human review.',
        'Error is measured as the average absolute difference between the final polling average and the certified national House popular-vote result.',
        'The case resolves after all states certify their results.',
      ],
      deadline: '2027-01-31',
      wordingStrength: 'highly-qualified',
      draftMeta: { models: ['claude-sonnet-5', 'grok-4.5'], aggregatedBy: 'claude-opus-5', searchUsed: true },
    },
    confirmation: 'awaiting-review',
    history: [
      {
        date: '2026-07-02T09:17:00.000Z',
        title: 'Submission received',
        kind: 'submission',
        actor: 'Submitter',
        detail:
          'Submitted by tagging the bot beneath the source post. A case page was created with the source link, identifier, and status only.',
        protocolVersion: 'v1.0',
        sealed: false,
      },
      {
        date: '2026-07-02T12:40:00.000Z',
        title: 'Internal draft prepared',
        kind: 'draft',
        actor: 'System',
        detail:
          'Independent research by claude-sonnet-5, grok-4.5; reconciled by claude-opus-5. Held for editorial review — nothing from the draft is published until a moderator approves it.',
        protocolVersion: 'v1.0',
        sealed: false,
      },
    ],
    protocolVersion: 'v1.0',
  },
  {
    caseId: 'LC-2025-0330',
    account: 'whitfieldmacro',
    title: 'No US recession declared for any quarter of 2025',
    sourceUrl: 'https://x.com/whitfieldmacro/status/1823456789012345',
    sourceDate: '2025-02-11',
    submittedAt: '2025-02-12',
    publishedAt: '2025-02-27',
    interpretation:
      'We interpret the statement as predicting that the NBER Business Cycle Dating Committee will not declare a recession beginning in any quarter of calendar year 2025, with the determination window remaining open through December 31, 2026.',
    criteria: [
      'Resolution source: announcements of the NBER Business Cycle Dating Committee.',
      'The case resolves criteria not met if a declared recession has a start date within calendar year 2025.',
      'The determination window closes December 31, 2026, reflecting the committee’s customary lag.',
    ],
    deadline: '2026-12-31',
    wordingStrength: 'emphatic',
    confirmation: 'disputed',
    resolution: 'unresolved',
    draftMeta: { models: ['claude-sonnet-5', 'grok-4.5'], aggregatedBy: 'claude-opus-5', searchUsed: true },
    reviewEdit: { changed: [], reviewedAt: '2025-02-27' },
    // Demo rows carry an explicit far-future review date. Without one the
    // scheduled-review backfill treats them as due immediately and spends a
    // real panel run on each — surprise spend on data that is illustrative.
    reviewDate: '2099-01-01',
    authorComment: {
      author: 'Dana Whitfield',
      handle: 'whitfieldmacro',
      date: '2026-06-19',
      text: 'My February post was explicitly conditional — “assuming no major trade-policy shock.” The April tariff package was exactly that shock, and the thread says so in the second post. I’ve asked the review to read the full thread, and I’m glad the record shows a dispute rather than a verdict.',
    },
    history: [
      {
        date: '2025-02-12T09:17:00.000Z',
        title: 'Submission received',
        detail: 'Someone asked for this statement to be recorded.',
        kind: 'submission',
        actor: 'Submitter',
        protocolVersion: 'v1.0',
        sealed: false,
      },
      {
        date: '2025-02-16T12:40:00.000Z',
        title: 'Review opened',
        detail: 'A scheduled review date arrived and the panel was run again.',
        kind: 'draft',
        actor: 'Moderator',
        protocolVersion: 'v1.0',
        sealed: false,
      },
      {
        date: '2025-02-27T15:03:00.000Z',
        title: 'Interpretation published',
        detail: 'Review approved the drafted wording and published it.',
        kind: 'publication',
        actor: 'Moderator',
        protocolVersion: 'v1.0',
        sealed: false,
      },
      {
        date: '2026-06-19T09:26:00.000Z',
        title: 'Author rejected the interpretation',
        kind: 'status',
        actor: 'Author',
        detail:
          'The author states: “The original post was conditional on a policy scenario that did not occur.” This disagreement is recorded and shown on the case page; it does not by itself change the published interpretation, and it is not a request to remove the case.',
        protocolVersion: 'v1.0',
        sealed: true,
      },
    ],
    protocolVersion: 'v1.0',
  },
  {
    caseId: 'LC-2024-0058',
    account: 'whitfieldmacro',
    title: 'At least three G20 central banks to run retail CBDC pilots by end of 2024',
    sourceUrl: 'https://x.com/whitfieldmacro/status/1745678901234567',
    sourceDate: '2024-01-22',
    submittedAt: '2024-01-24',
    publishedAt: '2024-02-08',
    interpretation:
      'We interpret the statement as predicting that at least three G20 central banks will operate retail central-bank digital currency pilots, open to members of the public, on or before December 31, 2024.',
    criteria: [
      'A pilot counts if a G20 central bank operates a retail CBDC program in which members of the public can hold and transact the instrument.',
      'Wholesale and interbank programs are excluded.',
      'Resolution sources: official central-bank publications.',
    ],
    deadline: '2024-12-31',
    wordingStrength: 'qualified',
    confirmation: 'confirmed',
    resolution: 'inconclusive',
    resolutionDate: '2025-03-02',
    resolutionBasis:
      'Two programs clearly satisfied the criteria. For the remaining candidates, official publications did not establish whether public participation met the definition fixed in the formulation. Available public information does not support a sufficiently reliable determination. The case may be reconsidered if meaningful new public information appears.',
    supportingEvidence: [
      {
        title: 'Central bank pilot program documentation, two qualifying programs',
        source: 'Official central-bank publications',
        url: 'https://example.com/cbdc-pilot-documentation',
        date: '2024-11-30',
        origin: 'independent-search' as const,
      },
    ],
    contradictoryEvidence: [
      {
        title: 'Third candidate program restricted to invited institutions',
        source: 'Official program terms, archived',
        url: 'https://example.com/cbdc-candidate-terms',
        date: '2024-12-14',
        origin: 'independent-search' as const,
      },
    ],
    draftMeta: { models: ['claude-sonnet-5', 'grok-4.5'], aggregatedBy: 'claude-opus-5', searchUsed: true },
    reviewEdit: { changed: ['title', 'criteria'], reviewedAt: '2024-02-08' },
    // Demo rows carry an explicit far-future review date. Without one the
    // scheduled-review backfill treats them as due immediately and spends a
    // real panel run on each — surprise spend on data that is illustrative.
    reviewDate: '2099-01-01',
    history: [
      {
        date: '2024-01-24T09:17:00.000Z',
        title: 'Submission received',
        detail: 'Someone asked for this statement to be recorded.',
        kind: 'submission',
        actor: 'Submitter',
        protocolVersion: 'v1.0',
        sealed: false,
      },
      {
        date: '2024-02-01T12:40:00.000Z',
        title: 'Author confirmed the formulation',
        detail: 'The author accepted the published reading as written.',
        kind: 'status',
        actor: 'Author',
        protocolVersion: 'v1.0',
        sealed: true,
      },
      {
        date: '2024-02-08T15:03:00.000Z',
        title: 'Interpretation published',
        detail: 'Review approved the drafted wording and published it.',
        kind: 'publication',
        actor: 'Moderator',
        protocolVersion: 'v1.0',
        sealed: false,
      },
      {
        date: '2025-03-02T09:26:00.000Z',
        title: 'Resolution approved: inconclusive',
        kind: 'resolution',
        actor: 'Moderator',
        detail:
          'A substantive resolution state under the protocol, distinct from unresolved. Reconsideration remains open on meaningful new public information.',
        protocolVersion: 'v1.0',
        sealed: false,
      },
    ],
    protocolVersion: 'v1.0',
  },
  {
    caseId: 'LC-2025-0512',
    account: 'whitfieldmacro',
    title: 'Federal Reserve to cut rates at least twice during 2025',
    sourceUrl: 'https://x.com/whitfieldmacro/status/1834567890123456',
    sourceDate: '2025-01-06',
    submittedAt: '2025-01-07',
    publishedAt: '2025-01-20',
    interpretation:
      'We interpret the statement as predicting that the Federal Open Market Committee will lower the target federal funds rate range at least twice during calendar year 2025.',
    criteria: [
      'Resolution source: FOMC policy statements.',
      'Each distinct downward adjustment of the target range counts as one cut, regardless of size.',
      'Emergency intermeeting cuts count.',
    ],
    deadline: '2025-12-31',
    wordingStrength: 'direct',
    confirmation: 'confirmed',
    resolution: 'criteria-met',
    resolutionDate: '2025-12-11',
    resolutionBasis:
      'FOMC statements record downward adjustments of the target range in September and December 2025, satisfying the two-cut threshold fixed in the formulation.',
    supportingEvidence: [
      {
        title: 'FOMC statement, September 2025 meeting',
        source: 'Federal Reserve',
        url: 'https://example.com/fomc-statement-2025-09',
        date: '2025-09-17',
        origin: 'independent-search' as const,
      },
      {
        title: 'FOMC statement, December 2025 meeting',
        source: 'Federal Reserve',
        url: 'https://example.com/fomc-statement-2025-12',
        date: '2025-12-10',
        origin: 'independent-search' as const,
      },
    ],
    contradictoryEvidence: [],
    draftMeta: { models: ['claude-sonnet-5', 'grok-4.5'], aggregatedBy: 'claude-opus-5', searchUsed: true },
    reviewEdit: { changed: [], reviewedAt: '2025-01-20' },
    // Demo rows carry an explicit far-future review date. Without one the
    // scheduled-review backfill treats them as due immediately and spends a
    // real panel run on each — surprise spend on data that is illustrative.
    reviewDate: '2099-01-01',
    history: [
      {
        date: '2025-01-07T09:17:00.000Z',
        title: 'Submission received',
        detail: 'Someone asked for this statement to be recorded.',
        kind: 'submission',
        actor: 'Submitter',
        protocolVersion: 'v1.0',
        sealed: false,
      },
      {
        date: '2025-01-15T12:40:00.000Z',
        title: 'Author confirmed the formulation',
        detail: 'The author accepted the published reading as written.',
        kind: 'status',
        actor: 'Author',
        protocolVersion: 'v1.0',
        sealed: true,
      },
      {
        date: '2025-01-20T15:03:00.000Z',
        title: 'Interpretation published',
        detail: 'Review approved the drafted wording and published it.',
        kind: 'publication',
        actor: 'Moderator',
        protocolVersion: 'v1.0',
        sealed: false,
      },
      {
        date: '2025-12-11T09:26:00.000Z',
        title: 'Resolution approved: criteria met',
        detail: 'A moderator decided the published criteria were met.',
        kind: 'resolution',
        actor: 'Moderator',
        protocolVersion: 'v1.0',
        sealed: false,
      },
    ],
    protocolVersion: 'v1.0',
  },
]

/**
 * Two resolution requests, showing the pipeline at different stages: one
 * just submitted (stage 1 only), one through stages 2–3 and waiting on a
 * moderator's stage-4 call.
 */
const resolutionRequests: ResolutionRequestSeed[] = [
  {
    caseId: 'LC-2026-0141',
    submittedBy: 'macrowatcher',
    trigger: 'evidence',
    proposedResolution: 'inconclusive',
    evidenceUrls: ['https://example.com/bls/cpi-2026-06'],
    explanation:
      'Six months of 2026 CPI prints are in and core inflation has hovered between 2.1% and 2.4% — hasn’t dipped under 2.0% yet, but it’s close enough each month that I don’t think we can call this unresolved much longer without a clearer trend.',
    submittedAt: '2026-07-10',
    status: 'pending',
  },
  {
    caseId: 'LC-2025-0912',
    submittedBy: 'martailves',
    trigger: 'evidence',
    proposedResolution: 'criteria-not-met',
    evidenceUrls: ['https://example.com/emo-battery-storage-2025'],
    explanation:
      'The named annual report is out. Full-year 2025 grid-scale additions came in at 17.4 GWh, below the 20 GWh threshold in the published interpretation.',
    submittedAt: '2026-03-15',
    status: 'approved',
  },
]

/* ---------------------------------------------------------------------------
   Panel runs for LC-2026-0087 — the one example case that carries a published
   program, at /cases/LC-2026-0087/procedure.

   Only the reviewer-only halves of these rows are invented. The `procedure`
   arrays are not: they are built by calling the same exported functions the
   live pipelines call, so what this dataset shows on the procedure page is the
   prompts, call graph, schemas and parameters actually in the code, and cannot
   drift from them. What varies per run — which models were on the panel, and
   what became of each call — is all that is stated here.
--------------------------------------------------------------------------- */

const SONNET = { model: 'claude-sonnet-5', searches: ['web' as const] }
const GROK = { model: 'grok-4.5', searches: ['web' as const, 'x' as const] }
const OPUS = { model: 'claude-opus-5', searches: ['web' as const] }
const HAIKU = { model: 'claude-haiku-4-5', searches: [] }

const panelRuns: PanelRunSeed[] = [
  {
    caseId: 'LC-2026-0087',
    kind: 'interpretation',
    ranAt: '2025-12-04',
    procedure: interpretationProgram({
      researchers: [
        { ...SONNET, status: 'ran' },
        { ...GROK, status: 'ran' },
      ],
      synthesizer: { ...OPUS, status: 'ran' },
    }),
    interpretationReports: [
      {
        model: 'claude-sonnet-5',
        classification: 'prediction',
        reasoning:
          'A dated commitment about the company the author runs, with a countable threshold. "Three cities" and "by July" are both explicit, so almost nothing has to be filled in; what does is what counts as operating, which the criteria fix.',
        title: 'Arclight to operate autonomous delivery in three cities by July 2026',
        interpretation:
          'We interpret the statement as predicting that Arclight Systems will operate a commercial autonomous delivery service, available to the public, in at least three distinct cities on or before July 1, 2026.',
        criteria: [
          'A city counts if members of the public can place and receive a delivery completed by an autonomous vehicle without a safety driver on board.',
          'Resolution sources: company announcements corroborated by at least one independent report of public availability.',
        ],
        deadline: '2026-07-01',
        wordingStrength: 'direct',
        contextUsed:
          'The quoted post asks about the Austin pilot specifically, which fixes "three cities" as three including Austin rather than three additional ones.',
        sources: ['https://example.com/arclight/austin-pilot'],
        ambiguities:
          'Whether a city with a safety driver aboard would count. Resolved against counting it, since the claim is about autonomy.',
        searchUsed: true,
      },
      {
        model: 'grok-4.5',
        classification: 'prediction',
        reasoning:
          'Reads the same way. The only live question is the deadline: "by July" could mean by July 1 or by July 31, and ordinary usage of "by <month>" is the start of it.',
        title: 'Arclight autonomous delivery live in three cities by July 2026',
        interpretation:
          'We interpret the statement as predicting that Arclight Systems will run public autonomous delivery in three or more cities by July 1, 2026.',
        criteria: [
          'Public availability, not an invite-only pilot.',
          'At least three distinct cities.',
        ],
        deadline: '2026-07-01',
        wordingStrength: 'direct',
        contextUsed: 'Same quoted post; the account is the company founder, so "we" is Arclight.',
        sources: ['https://example.com/arclight/austin-pilot'],
        ambiguities: 'Nothing material.',
        searchUsed: true,
      },
    ],
    interpretationSynthesis: {
      model: 'claude-opus-5',
      classification: 'prediction',
      reasoning:
        'Both reached the same claim and the same deadline. A\u2019s criteria are the more checkable of the two, so they were carried through with B\u2019s public-availability wording folded in.',
      searchUsed: false,
    },
    usage: [
      { model: 'claude-sonnet-5', role: 'researcher', inputTokens: 9_420, outputTokens: 1_180, webSearches: 3, xSearches: 0, searchUsed: true, costUsd: 0.0748 },
      { model: 'grok-4.5', role: 'researcher', inputTokens: 8_960, outputTokens: 1_040, webSearches: 2, xSearches: 2, searchUsed: true, costUsd: 0.0462 },
      { model: 'claude-opus-5', role: 'synthesizer', inputTokens: 6_310, outputTokens: 890, webSearches: 0, xSearches: 0, searchUsed: false, costUsd: 0.0538 },
    ],
    costUsd: 0.1748,
    outcome: 'approved-edited',
    outcomeAt: '2025-12-16',
  },
  {
    caseId: 'LC-2026-0087',
    kind: 'resolution',
    ranAt: '2026-05-12',
    procedure: resolutionProgram({
      trigger: 'evidence',
      triage: { ...HAIKU, status: 'ran' },
      researchers: [
        {
          ...SONNET,
          status: 'ran',
        },
        { ...GROK, status: 'ran' },
      ],
      synthesizer: { ...OPUS, status: 'ran' },
    }),
    resolutionReports: [
      {
        model: 'claude-sonnet-5',
        verdict: 'criteria-met',
        supportingSources: [
          'https://example.com/transport-weekly/arclight-nashville-tucson',
          'https://example.com/archive/arclight-availability-2026-05-12',
        ],
        contradictorySources: ['https://example.com/desert-ledger/arclight-phoenix-hours'],
        independentSupport:
          'Two genuinely independent lines: a trade outlet\u2019s reporting and an archived capture of the company\u2019s own booking flow. The remaining coverage restates the trade report.',
        sourceQuality: 'Trade press with a record on this beat, plus a primary archived capture.',
        uncertainty: 'Low on three cities; the fourth is corroborated only by the company.',
        unresolvedIssues:
          'Phoenix runs daylight hours only. The published criteria say nothing about hours of operation, so this does not bear on them — noting it because a reader may expect it to.',
        reasoning:
          'Public booking without a safety driver was verified in Austin, Nashville and Tucson before the deadline. Three cities is the threshold.',
        searchUsed: true,
      },
      {
        model: 'grok-4.5',
        verdict: 'criteria-met',
        supportingSources: ['https://example.com/transport-weekly/arclight-nashville-tucson'],
        contradictorySources: [],
        independentSupport: 'One outlet plus the company\u2019s own posts, which are not independent of each other.',
        sourceQuality: 'Adequate, though thinner than I would like for a four-city claim.',
        uncertainty: 'Moderate. I could not independently confirm Tucson outside the trade report.',
        unresolvedIssues: 'None bearing on the published criteria.',
        reasoning: 'The threshold is three, and three are corroborated. The fourth city is not load-bearing.',
        searchUsed: true,
      },
    ],
    resolutionSynthesis: {
      model: 'claude-opus-5',
      verdict: 'criteria-met',
      reasoning:
        'Both verdicts agree, and the clean-context researcher reached it without seeing the submission, which is what the asymmetry is for. Three cities are corroborated independently of anything the submitter offered.',
      searchUsed: true,
    },
    usage: [
      { model: 'claude-haiku-4-5', role: 'triage', inputTokens: 1_240, outputTokens: 120, webSearches: 0, xSearches: 0, searchUsed: false, costUsd: 0.0019 },
      { model: 'claude-sonnet-5', role: 'researcher', inputTokens: 11_800, outputTokens: 1_460, webSearches: 5, xSearches: 0, searchUsed: true, costUsd: 0.1073 },
      { model: 'grok-4.5', role: 'researcher', inputTokens: 10_400, outputTokens: 1_210, webSearches: 3, xSearches: 1, searchUsed: true, costUsd: 0.0483 },
      { model: 'claude-opus-5', role: 'synthesizer', inputTokens: 8_900, outputTokens: 1_020, webSearches: 1, xSearches: 0, searchUsed: true, costUsd: 0.0800 },
    ],
    costUsd: 0.2375,
    outcome: 'approved-verbatim',
    outcomeAt: '2026-05-14',
  },
]

/**
 * Install the whole worked example on LC-2026-0087 without touching anything
 * else — `npx convex run seed:attachExample`.
 *
 * Both halves of what that case demonstrates: the panel runs behind its
 * procedure page, and the review-edit record behind the diff on the case page.
 * Separate from the reset below because that one deletes every case, account
 * and request first, which is right for a design deployment and catastrophic
 * anywhere real.
 *
 * Only meaningful where LC-2026-0087 exists and its published wording still
 * matches the seed's — the stored diff is computed against that wording, and
 * against different text it would mark the wrong words. It says so rather than
 * writing a diff that does not describe the case it is attached to.
 */
export const attachExample = internalMutation({
  args: {},
  returns: v.string(),
  handler: async (ctx) => {
    const example = cases.find((record) => record.caseId === 'LC-2026-0087')!
    const record = await ctx.db
      .query('cases')
      .withIndex('by_caseId', (q) => q.eq('caseId', 'LC-2026-0087'))
      .unique()
    if (!record) {
      return 'No LC-2026-0087 on this deployment. Run the full seed first (seed:default), which creates it.'
    }

    const existing = await ctx.db
      .query('panelRuns')
      .withIndex('by_caseId', (q) => q.eq('caseId', 'LC-2026-0087'))
      .collect()
    for (const row of existing) {
      await ctx.db.delete(row._id)
    }
    for (const run of panelRuns) {
      await ctx.db.insert('panelRuns', run)
    }

    if (record.interpretation !== example.interpretation) {
      await ctx.db.patch(record._id, { reviewEdit: undefined })
      return 'Panel runs attached at /cases/LC-2026-0087/procedure. The diff was NOT attached: this case\u2019s published wording differs from the example\u2019s, and the stored diff describes the example\u2019s.'
    }
    await ctx.db.patch(record._id, { reviewEdit: example.reviewEdit })
    return 'Attached. Diff: /cases/LC-2026-0087 (press \u201cShow what review changed\u201d). Program: /cases/LC-2026-0087/procedure'
  },
})

/** Reset all tables to the example dataset. Safe to run repeatedly. */
export default internalMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    for (const row of await ctx.db.query('cases').take(500)) {
      await ctx.db.delete(row._id)
    }
    for (const row of await ctx.db.query('accounts').take(500)) {
      await ctx.db.delete(row._id)
    }
    for (const row of await ctx.db.query('resolutionRequests').take(500)) {
      await ctx.db.delete(row._id)
    }
    for (const row of await ctx.db.query('panelRuns').take(500)) {
      await ctx.db.delete(row._id)
    }
    for (const account of accounts) {
      await ctx.db.insert('accounts', account)
    }
    for (const record of cases) {
      await ctx.db.insert('cases', {
        ...record,
        normalizedSourceUrl: normalizeSourceUrl(record.sourceUrl),
        // Example data is published as-is: nothing here is awaiting a check
        // or hidden.
        awaitingAttribution: false,
        suppressed: false,
        restoreRequested: false,
      })
    }
    for (const request of resolutionRequests) {
      await ctx.db.insert('resolutionRequests', request)
    }
    for (const run of panelRuns) {
      await ctx.db.insert('panelRuns', run)
    }
    return null
  },
})
