/**
 * The published record of how a model run was conducted.
 *
 * Not a transcript. What is published is the *program* the run executed: the
 * calls it makes, in order, the instructions each one is given, the schema
 * each answer must satisfy, the tools each one holds — with every value the
 * run happened to be handed left as a named parameter rather than filled in.
 * A program does not contain its inputs; it declares them.
 *
 * That framing settles what would otherwise be a long series of separate
 * judgement calls. A model's answer is a value, so it is a parameter, and an
 * unreviewed answer never reaches a public page. The post text fetched from X
 * is a value, so it is a parameter, and this page never becomes the place a
 * third party's post gets republished with no route to having it taken down.
 * The case's own interpretation and criteria are values too, and they are
 * already on the case page, where they belong. What is left is the part a
 * reader has no other way to check and the only part the question is really
 * about: what the models were told to do.
 *
 * Each parameter is declared with a description, so the program reads as a
 * program — every `{{name}}` in a prompt has an entry saying what gets
 * substituted there and, where it matters, that it is not published.
 */

export type ProcedureStatus = 'ran' | 'skipped' | 'failed'

export interface ProcedureParameter {
  /** Matches a `{{name}}` in the step's prompts. */
  name: string
  description: string
}

export interface ProcedureStep {
  order: number
  label: string
  role: 'researcher' | 'synthesizer' | 'triage'
  model: string
  parameters: ProcedureParameter[]
  systemPrompt: string
  userPrompt: string
  outputSchema: string
  tools: string[]
  status: ProcedureStatus
  /**
   * Why a step was skipped or failed. A fact about the run's control flow,
   * never about what any model concluded.
   */
  note?: string
}

/** A parameter reference, as it appears inside a recorded prompt. */
export function param(name: string): string {
  return `{{${name}}}`
}

/** Serialize a schema the way the procedure page shows it. */
export function schemaText(schema: object): string {
  return JSON.stringify(schema, null, 2)
}

/**
 * What became of one call — the only thing a particular run contributes to
 * its own program. Everything else is the program.
 *
 * Each pipeline exports a function from these to the published steps
 * (`interpretationProgram`, `resolutionProgram`), which is what makes the
 * example dataset trustworthy: it builds its procedure the same way a live
 * run does, so a reader is never shown a hand-copied paraphrase that has
 * drifted from the code.
 */
export interface CallOutcome {
  model: string
  searches: Array<'web' | 'x'>
  status: ProcedureStatus
  note?: string
}
