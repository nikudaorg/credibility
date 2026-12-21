/**
 * Word diffs, in the only form this archive can publish.
 *
 * A case shows what editorial review did to the models' draft. The obvious way
 * to show that is a two-sided diff, and this project cannot use it: the
 * left-hand side is unreviewed model text about a named person, and putting it
 * on a public page is exactly what the review gate exists to prevent. So the
 * diff is one-sided. Kept and added words are published — they are the
 * approved text, already public — and every deletion collapses to a marker
 * that says a cut happened here and nothing else.
 *
 * Two properties that marker has to have, and both are easy to lose:
 *
 * It carries no content. Never the removed words, never a length, never a
 * character count that a reader could work backwards from.
 *
 * It carries no count. Consecutive deletions merge into one marker, because a
 * run of them would publish how many words were removed — a small leak, but a
 * real one, and the sort that survives review precisely because it looks like
 * a rendering detail rather than a disclosure.
 */

export type DiffSegment =
  | { kind: 'kept'; text: string }
  | { kind: 'added'; text: string }
  | { kind: 'cut' }

/**
 * Beyond this many tokens on either side, the quadratic table is not worth
 * allocating for prose this short — anything that long is a rewrite, and is
 * recorded as one.
 */
const MAX_TOKENS = 400

/** Words with their trailing whitespace, so concatenation restores the text exactly. */
function tokenize(text: string): string[] {
  return text.match(/\S+\s*/g) ?? []
}

/** Longest common subsequence of two token lists, as a table of lengths. */
function lcsTable(a: string[], b: string[]): Uint32Array {
  const width = b.length + 1
  const table = new Uint32Array((a.length + 1) * width)
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      table[i * width + j] =
        a[i] === b[j]
          ? table[(i + 1) * width + j + 1] + 1
          : Math.max(table[(i + 1) * width + j], table[i * width + j + 1])
    }
  }
  return table
}

/**
 * The published diff from `before` (the draft) to `after` (what was approved).
 *
 * `before` is read and never returned. Callers may pass unreviewed text
 * freely; what comes back is safe to store on a public field.
 */
export function publishableDiff(before: string, after: string): DiffSegment[] {
  const from = tokenize(before)
  const to = tokenize(after)

  if (from.length === 0) return to.length > 0 ? [{ kind: 'added', text: after }] : []
  if (to.length === 0) return [{ kind: 'cut' }]
  if (from.length > MAX_TOKENS || to.length > MAX_TOKENS) {
    return [{ kind: 'cut' }, { kind: 'added', text: after }]
  }

  const width = to.length + 1
  const table = lcsTable(from, to)
  const segments: DiffSegment[] = []

  /**
   * Appended through here so the invariants hold by construction rather than
   * by every call site remembering them: runs of one kind merge, and a cut
   * never repeats.
   */
  const push = (segment: DiffSegment) => {
    const last = segments[segments.length - 1]
    if (segment.kind === 'cut') {
      if (last?.kind === 'cut') return
      segments.push(segment)
      return
    }
    if (last && last.kind === segment.kind) {
      last.text += segment.text
      return
    }
    segments.push(segment)
  }

  let i = 0
  let j = 0
  while (i < from.length && j < to.length) {
    if (from[i] === to[j]) {
      push({ kind: 'kept', text: from[i] })
      i++
      j++
    } else if (table[(i + 1) * width + j] >= table[i * width + j + 1]) {
      push({ kind: 'cut' })
      i++
    } else {
      push({ kind: 'added', text: to[j] })
      j++
    }
  }
  if (i < from.length) push({ kind: 'cut' })
  for (; j < to.length; j++) push({ kind: 'added', text: to[j] })

  return segments
}

/**
 * Shared vocabulary, as a fraction of the *shorter* text's vocabulary.
 *
 * Not a fraction of the combined vocabulary, which was the first attempt and
 * was wrong in the commonest case there is: a reviewer who keeps a criterion
 * and qualifies it at length. "Resolution sources: company announcements"
 * growing into "…corroborated by at least one independent report of public
 * availability" shares nearly all of the original and only a fifth of the
 * union, so a symmetric measure scores it as unrelated and the page then
 * claims one criterion was deleted and another invented. Measuring against the
 * shorter side asks the question actually being asked — is this a rewrite of
 * that — rather than how alike two strings are.
 */
function similarity(a: string, b: string): number {
  const words = (text: string) => new Set(text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [])
  const left = words(a)
  const right = words(b)
  if (left.size === 0 || right.size === 0) return 0
  let shared = 0
  for (const word of left) if (right.has(word)) shared++
  return shared / Math.min(left.size, right.size)
}

/**
 * How much of the shorter criterion must survive in the other before one is
 * called a rewrite of it. Below this they are separate criteria, one added and
 * one cut.
 */
const REWRITE_THRESHOLD = 0.5

/**
 * The same, over a list of criteria.
 *
 * Criteria change in two ways that have to be told apart: one gets reworded,
 * or the list itself gains and loses entries. Identical entries pair first, so
 * a reordering never reads as a rewrite. The rest pair by best available
 * similarity — but only above a threshold, because pairing whatever is left
 * over in order would present a wholly new criterion as an edit of an
 * unrelated dropped one, which is a claim about the reviewer's reasoning that
 * nothing supports.
 *
 * Returns one segment list per *published* criterion, then a bare cut for each
 * draft criterion that survives nowhere — the list's own deletions, marked the
 * same way and revealing as little.
 */
export function publishableListDiff(before: string[], after: string[]): DiffSegment[][] {
  const spare = [...before]
  const take = (index: number) => spare.splice(index, 1)[0]

  const exact: Array<string | null> = after.map((criterion) => {
    const at = spare.indexOf(criterion)
    return at === -1 ? null : take(at)
  })

  const result = after.map((criterion, index) => {
    if (exact[index] !== null) return [{ kind: 'kept' as const, text: criterion }]
    let best = -1
    let bestScore = REWRITE_THRESHOLD
    spare.forEach((candidate, at) => {
      const score = similarity(candidate, criterion)
      if (score >= bestScore) {
        best = at
        bestScore = score
      }
    })
    return best === -1
      ? [{ kind: 'added' as const, text: criterion }]
      : publishableDiff(take(best), criterion)
  })

  for (let n = 0; n < spare.length; n++) result.push([{ kind: 'cut' as const }])
  return result
}
