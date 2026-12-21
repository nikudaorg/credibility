/**
 * Shared model-calling machinery for the review panel.
 *
 * Every stage that talks to a model goes through this file, so the roster,
 * the provider wire formats, and the cost accounting live in exactly one
 * place. Three roles, deliberately not interchangeable:
 *
 *   researchers  — two of them, on *different providers*, each with its own
 *                  live search. Cross-provider independence is the point:
 *                  they should be able to find different sources and reach
 *                  different readings, because a disagreement between them is
 *                  information a reviewer wants, and two runs of one model
 *                  cannot produce it.
 *   synthesizer  — one stronger model that reconciles the two reports. Its
 *                  job is to resolve the *reason* for a disagreement, not to
 *                  count votes, so it is given both reports in full and its
 *                  own search for the case where the disagreement turns on a
 *                  fact neither researcher established.
 *   triage       — the cheap tier, used only to screen the unbounded evidence
 *                  channel before a panel is spent on it.
 *
 * Providers are selected by env-key presence alone; there is no runtime
 * config to drift. An absent key is a broken deployment and throws. Nothing
 * here degrades: every role either runs as specified or the whole panel
 * fails, leaving the case unpublished and the failure on the review queue.
 */

const ANTHROPIC_ENDPOINT = 'https://api.anthropic.com/v1/messages'
const ANTHROPIC_VERSION = '2023-06-01'
const XAI_ENDPOINT = 'https://api.x.ai/v1/responses'

/**
 * Model identifiers. Dateless Claude IDs are pinned snapshots from the 4.6
 * generation onward, not evergreen aliases, so these are as specific as a
 * date suffix would be. `grok-4.5` rather than `grok-4.5-latest` for the same
 * reason — xAI documents the bare name as the concrete model and the
 * `-latest` form as a moving alias.
 */
const RESEARCHER_ANTHROPIC = 'claude-sonnet-5'
const RESEARCHER_XAI = 'grok-4.5'
const SYNTHESIZER = 'claude-opus-5'
const TRIAGE = 'claude-haiku-4-5'

/**
 * Published list prices per million tokens, used only to record what a case
 * cost. Deliberately list rather than promotional: Sonnet 5 carries
 * introductory pricing through 2026-08-31, and an estimate that silently
 * halves when that lapses is worse than one that reads slightly high
 * throughout.
 */
const TOKEN_RATES: Record<string, { input: number; output: number }> = {
  'claude-opus-5': { input: 5, output: 25 },
  'claude-sonnet-5': { input: 3, output: 15 },
  'claude-haiku-4-5': { input: 1, output: 5 },
  // xAI tiers on prompt length at 200k; every prompt this app sends is far
  // below that, so the lower tier is the honest figure.
  'grok-4.5': { input: 2, output: 6 },
}

/** $10 per 1,000 searches on the Claude API. */
const ANTHROPIC_SEARCH_USD = 0.01
/** $5 per 1,000 invocations on xAI — the same rate for web and X search. */
const XAI_TOOL_CALL_USD = 0.005

/**
 * What one model call cost and what it actually did. Recorded per run
 * because none of it can be reconstructed afterwards, and because
 * `searchUsed` is a disclosure the protocol requires (§7: each review records
 * whether it really had live search).
 */
export interface ModelUsage {
  model: string
  inputTokens: number
  outputTokens: number
  /** Live web searches actually performed, from the provider's own count. */
  webSearches: number
  /** Live X searches actually performed. Always 0 off xAI. */
  xSearches: number
  /**
   * Honest: false means search was offered and the model never reached for
   * it, so the answer rests on model knowledge. Never inferred from whether
   * the tool was *available*.
   */
  searchUsed: boolean
  costUsd: number
}

export interface PanelCall {
  /** The raw JSON text the model produced against the requested schema. */
  json: string
  usage: ModelUsage
}

function tokenCost(model: string, inputTokens: number, outputTokens: number): number {
  const rate = TOKEN_RATES[model]
  // An unpriced model used to cost $0, which meant a renamed or mistyped model
  // id made every run free and the daily ceiling unreachable.
  if (!rate) throw new Error(`No published token rate for ${model}; add it to TOKEN_RATES.`)
  return (inputTokens / 1_000_000) * rate.input + (outputTokens / 1_000_000) * rate.output
}

/* ---------------------------------------------------------------------------
   Anthropic transport.

   A searching stage asks for the schema and the search tool in one request,
   and falls back to search-then-extract if the API refuses that combination.
   The docs say structured output is incompatible with citations and web search
   always cites, but that is stated for document citations and does not clearly
   extend to search ones — so the fallback exists to be correct either way
   rather than to encode a guess. Either path ends with the schema enforced by
   the API, which is the property worth keeping: a JSON shape merely asked for
   in a prompt is a request, not a guarantee.
--------------------------------------------------------------------------- */

interface AnthropicResponse {
  stop_reason: string
  content: Array<{ type: string; text?: string }>
  usage?: {
    input_tokens?: number
    output_tokens?: number
    server_tool_use?: { web_search_requests?: number }
  }
}

/** Models on the 4.6 generation and later take adaptive thinking; Haiku 4.5 does not. */
function supportsAdaptiveThinking(model: string): boolean {
  return model !== TRIAGE
}

/** Carries the status and body so callers can tell a shape rejection from a real failure. */
class AnthropicHttpError extends Error {
  constructor(
    readonly status: number,
    readonly body: string,
    model: string,
  ) {
    super(`${model}: HTTP ${status} ${body}`)
  }
}

async function anthropicRequest(
  apiKey: string,
  body: Record<string, unknown>,
  timeoutMs: number,
): Promise<AnthropicResponse> {
  const response = await fetch(ANTHROPIC_ENDPOINT, {
    method: 'POST',
    headers: {
      'x-api-key': apiKey,
      'anthropic-version': ANTHROPIC_VERSION,
      'content-type': 'application/json',
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  })
  if (!response.ok) {
    throw new AnthropicHttpError(response.status, await response.text(), body.model as string)
  }
  const message = (await response.json()) as AnthropicResponse
  // A safety refusal arrives as a 200 with an empty or partial body, so it
  // has to be checked before anything reads content.
  if (message.stop_reason === 'refusal') throw new Error(`${body.model as string}: refused`)
  return message
}

/** A structured call with no tools. Used for extraction, synthesis, and triage. */
async function anthropicStructured(
  apiKey: string,
  model: string,
  system: string,
  user: string,
  schema: object,
): Promise<PanelCall> {
  const message = await anthropicRequest(
    apiKey,
    {
      model,
      max_tokens: 8192,
      system,
      messages: [{ role: 'user', content: user }],
      ...(supportsAdaptiveThinking(model)
        ? { thinking: { type: 'adaptive' }, output_config: { effort: 'high', format: { type: 'json_schema', schema } } }
        : // Haiku 4.5 rejects both adaptive thinking and the effort
          // parameter, so the triage tier sends neither.
          { output_config: { format: { type: 'json_schema', schema } } }),
    },
    120_000,
  )
  const text = message.content.find((block) => block.type === 'text')?.text
  if (!text) throw new Error(`${model}: empty completion`)
  return {
    json: text,
    usage: {
      model,
      inputTokens: message.usage?.input_tokens ?? 0,
      outputTokens: message.usage?.output_tokens ?? 0,
      webSearches: 0,
      xSearches: 0,
      searchUsed: false,
      costUsd: tokenCost(model, message.usage?.input_tokens ?? 0, message.usage?.output_tokens ?? 0),
    },
  }
}

/**
 * The server-side search loop.
 *
 * The server runs the searches itself; `pause_turn` means it wants the same
 * request re-sent with the partial assistant turn appended, so we loop on that
 * a bounded number of times rather than treating it as an end state (which
 * would silently return a truncated answer).
 *
 * With a schema, the final text is the structured object. Without one, it is
 * the model's free-text findings, which a second call then extracts.
 */
async function anthropicSearchLoop(
  apiKey: string,
  model: string,
  system: string,
  user: string,
  maxSearches: number,
  schema?: object,
): Promise<{ text: string; inputTokens: number; outputTokens: number; searches: number }> {
  const messages: Array<{ role: string; content: unknown }> = [{ role: 'user', content: user }]
  let inputTokens = 0
  let outputTokens = 0
  let searches = 0
  for (let attempt = 0; attempt < 4; attempt++) {
    const message = await anthropicRequest(
      apiKey,
      {
        model,
        max_tokens: 16_000,
        system,
        thinking: { type: 'adaptive' },
        output_config: schema
          ? { effort: 'high', format: { type: 'json_schema', schema } }
          : { effort: 'high' },
        tools: [{ type: 'web_search_20260318', name: 'web_search', max_uses: maxSearches }],
        messages,
      },
      300_000,
    )
    inputTokens += message.usage?.input_tokens ?? 0
    outputTokens += message.usage?.output_tokens ?? 0
    // The provider's own count, not a guess from which blocks came back.
    searches += message.usage?.server_tool_use?.web_search_requests ?? 0
    if (message.stop_reason === 'pause_turn') {
      messages.push({ role: 'assistant', content: message.content })
      continue
    }
    // Joined without a separator on purpose. Citations split a response into
    // several text blocks at cited spans, and when the response *is* JSON those
    // boundaries can fall inside a string literal — inserting a newline there
    // would produce invalid JSON out of a perfectly good answer.
    const text = message.content
      .filter((block) => block.type === 'text' && block.text)
      .map((block) => block.text)
      .join('')
    if (!text) throw new Error(`${model}: empty response from the search loop`)
    return { text, inputTokens, outputTokens, searches }
  }
  throw new Error(`${model}: search did not complete within the continuation limit`)
}

/**
 * Research with live search, returning a schema-conforming object in one call.
 *
 * There used to be a search-then-extract fallback here, taken silently when
 * the API rejected a schema and the search tool together. It is gone. The
 * extraction step can only see what the research step chose to write down, so
 * anything the researcher found but did not narrate was lost — a materially
 * weaker read of the same evidence, recorded nowhere and invisible on the
 * case. If the API does refuse this combination, that is worth an outage and
 * a deliberate fix rather than a quieter answer nobody knows they got.
 */
async function anthropicResearch(
  apiKey: string,
  model: string,
  system: string,
  user: string,
  schema: object,
  maxSearches: number,
): Promise<PanelCall> {
  const single = await anthropicSearchLoop(apiKey, model, system, user, maxSearches, schema)
  return {
    json: single.text,
    usage: {
      model,
      inputTokens: single.inputTokens,
      outputTokens: single.outputTokens,
      webSearches: single.searches,
      xSearches: 0,
      searchUsed: single.searches > 0,
      costUsd:
        tokenCost(model, single.inputTokens, single.outputTokens) +
        single.searches * ANTHROPIC_SEARCH_USD,
    },
  }
}

/* ---------------------------------------------------------------------------
   xAI transport.

   One phase, not two: xAI documents structured outputs as combinable with
   its agentic search tools, so a single request can search and return a
   schema-conforming object. Both search tools are offered — web search plus
   X search, which is the reason this provider is on the panel at all, since
   the material under review is an X post and X search reads posts, users,
   and threads natively.
--------------------------------------------------------------------------- */

interface XaiResponse {
  status?: string
  error?: unknown
  incomplete_details?: unknown
  output?: unknown
  usage?: {
    input_tokens?: number
    output_tokens?: number
    server_side_tool_usage_details?: { web_search_calls?: number; x_search_calls?: number }
  }
}

/**
 * Collect every `output_text` payload in a Responses-API result.
 *
 * Walks the structure rather than indexing into it: the `output` array
 * interleaves reasoning, server-tool, and message items whose order and
 * nesting are not guaranteed, so a fixed path like `output[0].content[0]`
 * breaks the first time a search runs before the answer.
 */
function collectXaiText(node: unknown, into: string[]): void {
  if (Array.isArray(node)) {
    for (const item of node) collectXaiText(item, into)
    return
  }
  if (node === null || typeof node !== 'object') return
  const record = node as Record<string, unknown>
  if (record.type === 'output_text' && typeof record.text === 'string') {
    into.push(record.text)
    return
  }
  for (const value of Object.values(record)) collectXaiText(value, into)
}

async function xaiResearch(
  apiKey: string,
  model: string,
  system: string,
  user: string,
  schema: object,
): Promise<PanelCall> {
  const response = await fetch(XAI_ENDPOINT, {
    method: 'POST',
    headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      model,
      instructions: system,
      input: [{ role: 'user', content: user }],
      // Reasoning effort is a cost lever here rather than a quality one:
      // the research this stage does is bounded by the tools, not by how
      // long the model deliberates before using them.
      reasoning_effort: 'medium',
      max_output_tokens: 16_000,
      tools: [{ type: 'web_search' }, { type: 'x_search' }],
      text: { format: { type: 'json_schema', name: 'report', schema, strict: true } },
    }),
    signal: AbortSignal.timeout(300_000),
  })
  if (!response.ok) throw new Error(`${model}: HTTP ${response.status} ${await response.text()}`)
  const body = (await response.json()) as XaiResponse
  if (body.error) throw new Error(`${model}: ${JSON.stringify(body.error)}`)
  if (body.status && body.status !== 'completed') {
    throw new Error(`${model}: status ${body.status} ${JSON.stringify(body.incomplete_details ?? {})}`)
  }
  const texts: string[] = []
  collectXaiText(body.output, texts)
  const json = texts.join('')
  if (!json.trim()) throw new Error(`${model}: empty completion`)
  const inputTokens = body.usage?.input_tokens ?? 0
  const outputTokens = body.usage?.output_tokens ?? 0
  const webSearches = body.usage?.server_side_tool_usage_details?.web_search_calls ?? 0
  const xSearches = body.usage?.server_side_tool_usage_details?.x_search_calls ?? 0
  return {
    json,
    usage: {
      model,
      inputTokens,
      outputTokens,
      webSearches,
      xSearches,
      searchUsed: webSearches + xSearches > 0,
      costUsd:
        tokenCost(model, inputTokens, outputTokens) + (webSearches + xSearches) * XAI_TOOL_CALL_USD,
    },
  }
}

/* ---------------------------------------------------------------------------
   The roster.
--------------------------------------------------------------------------- */

export interface Researcher {
  /** Recorded on the published case — the protocol discloses which models contributed. */
  name: string
  /** Which networks this researcher can search live. Shown to the reviewer. */
  searches: Array<'web' | 'x'>
  run: (system: string, user: string, schema: object) => Promise<PanelCall>
}

export interface Synthesizer {
  name: string
  /** Which networks this synthesizer can search live. Published on the case's procedure. */
  searches: Array<'web' | 'x'>
  /** Reconcile two reports. Search is available for a disputed or missing fact. */
  run: (system: string, user: string, schema: object) => Promise<PanelCall>
}

export interface Triage {
  name: string
  /** Empty: screening is a no-tools call, and the procedure says so. */
  searches: Array<'web' | 'x'>
  run: (system: string, user: string, schema: object) => Promise<PanelCall>
}

/** Provider tool names, as the published call graph lists them. */
export function toolNames(searches: Array<'web' | 'x'>): string[] {
  return searches.map((network) => (network === 'web' ? 'web_search' : 'x_search'))
}

function requireKey(name: string): string {
  const key = process.env[name]
  if (!key) {
    throw new Error(
      `${name} is not set. The panel runs on two independent providers or it does not run; there is no one-researcher mode.`,
    )
  }
  return key
}

/**
 * The two independent researchers, in roster order.
 *
 * Always exactly two, on different providers. A missing key is a broken
 * deployment, not a smaller panel: cross-provider disagreement is the only
 * signal the second researcher exists to produce, and a run that quietly
 * proceeds without it publishes something the rules describe as reconciled
 * when nothing reconciled it.
 */
export function researchers(): [Researcher, Researcher] {
  const anthropicKey = requireKey('ANTHROPIC_API_KEY')
  const xaiKey = requireKey('XAI_API_KEY')
  return [
    {
      name: RESEARCHER_ANTHROPIC,
      searches: ['web'],
      run: (system, user, schema) =>
        anthropicResearch(anthropicKey, RESEARCHER_ANTHROPIC, system, user, schema, 8),
    },
    {
      name: RESEARCHER_XAI,
      searches: ['web', 'x'],
      run: (system, user, schema) => xaiResearch(xaiKey, RESEARCHER_XAI, system, user, schema),
    },
  ]
}

export function synthesizer(): Synthesizer {
  const apiKey = requireKey('ANTHROPIC_API_KEY')
  return {
    name: SYNTHESIZER,
    searches: ['web'],
    run: (system, user, schema) => anthropicResearch(apiKey, SYNTHESIZER, system, user, schema, 4),
  }
}

/**
 * The cheap tier, used only to screen the unbounded evidence channel. Never
 * substituted by a full-price model: the whole reason this stage exists is
 * that it runs on everything submitted, spam included.
 */
export function triage(): Triage {
  const apiKey = requireKey('ANTHROPIC_API_KEY')
  return {
    name: TRIAGE,
    searches: [],
    run: (system, user, schema) => anthropicStructured(apiKey, TRIAGE, system, user, schema),
  }
}

/** Sum per-call usage into the figure recorded for a whole panel run. */
export function totalCost(usages: ModelUsage[]): number {
  return usages.reduce((sum, usage) => sum + usage.costUsd, 0)
}
