import { v } from 'convex/values'
import { type MutationCtx, internalQuery } from './_generated/server'
import { notify } from './lib/observe'

/**
 * A ceiling on what the panels can spend in a day, across every case and
 * every trigger.
 *
 * The per-submitter rate limit was the only limiter before this, and it
 * bounds the wrong quantity: it caps how often *one* handle can act, while
 * the bill is driven by how many panel runs happen in total. X accounts are
 * free, so N sock puppets multiply the ceiling by N, and two of the three
 * triggers — a scheduled review, an evidence submission on someone else's
 * case — are not gated by it at all. This is the backstop that does not care
 * how the spend arrived.
 *
 * It is deliberately a *soft* per-day cap. The check runs before a panel
 * starts and the total is written after it finishes, so a run already in
 * flight is never killed part-way (which would spend the money and keep
 * nothing) and a burst of concurrent starts can cross the line together. The
 * overshoot is bounded by the cost of the runs in flight, not by the day.
 * The guarantee is "this stops within roughly one panel's cost of the cap",
 * not "this never exceeds the cap by a cent".
 *
 * Reaching it is an operational failure, not a product state. Callers throw:
 * they used to record an orderly "no panel was run" outcome and report
 * success, which meant a spent budget looked like a finished case.
 */
function dailyLimitUsd(): number {
  const raw = process.env.PANEL_DAILY_BUDGET_USD
  // No default. A ceiling nobody chose is a ceiling nobody is watching, and
  // the obvious emergency keystroke — setting it to 0 — used to fall through
  // to 25, which is the opposite of what it looks like.
  if (raw === undefined) {
    throw new Error('PANEL_DAILY_BUDGET_USD is not set; the panels have no spend ceiling.')
  }
  const limit = Number(raw)
  if (!Number.isFinite(limit) || limit < 0) {
    throw new Error(`PANEL_DAILY_BUDGET_USD is not a usable number: ${JSON.stringify(raw)}.`)
  }
  return limit
}

/** UTC, so the window does not shift with the deployment's locale. */
export function spendDay(): string {
  return new Date().toISOString().slice(0, 10)
}

/**
 * Whether today's spend has already reached the ceiling.
 *
 * Returns the numbers as well as the verdict so the caller can say what it
 * refused and why — a panel that stops without naming its reason looks
 * identical to a panel that failed.
 */
export const checkDailyBudget = internalQuery({
  args: {},
  returns: v.object({
    exhausted: v.boolean(),
    spentUsd: v.number(),
    limitUsd: v.number(),
  }),
  handler: async (ctx) => {
    const limitUsd = dailyLimitUsd()
    const row = await ctx.db
      .query('panelSpend')
      .withIndex('by_day', (q) => q.eq('day', spendDay()))
      .unique()
    const spentUsd = row?.costUsd ?? 0
    return { exhausted: spentUsd >= limitUsd, spentUsd, limitUsd }
  },
})

/**
 * Add a finished run's cost to today's total.
 *
 * A plain helper rather than a mutation, so it runs inside the same
 * transaction as the mutation that stores the run. The ledger then cannot
 * drift from the runs it totals: either both land or neither does. A
 * separately scheduled write could fail on its own and leave spend
 * uncounted, which is the one failure this gate must not have — it would
 * under-report forever and quietly raise the real ceiling.
 */
export async function addSpend(ctx: MutationCtx, costUsd: number): Promise<void> {
  if (!(costUsd > 0)) return
  const day = spendDay()
  const row = await ctx.db
    .query('panelSpend')
    .withIndex('by_day', (q) => q.eq('day', day))
    .unique()
  const before = row?.costUsd ?? 0
  const after = before + costUsd
  if (row) await ctx.db.patch(row._id, { costUsd: after })
  else await ctx.db.insert('panelSpend', { day, costUsd })

  /**
   * The one warning that arrives while there is still something to do about
   * it.
   *
   * Reaching the ceiling is reported too (`budget.exhausted`, from the
   * callers that refuse to start), but by then every panel is already
   * failing and the day is lost. This fires on the way up, once — only on
   * the run that crosses the line, since `before` was below it and will not
   * be again today — so raising the ceiling or stopping whatever is
   * spending is still an option rather than a post-mortem.
   */
  const limit = dailyLimitUsd()
  const threshold = limit * WARN_AT
  if (limit > 0 && before < threshold && after >= threshold) {
    await notify(ctx, {
      event: 'budget.warning',
      level: 'warning',
      message: `Daily model spend has passed ${Math.round(WARN_AT * 100)}% — $${after.toFixed(2)} of $${limit}`,
      group: 'daily',
      attributes: { spent_usd: after.toFixed(2), limit_usd: limit, day },
    })
  }
}

/** How far into the day's ceiling is far enough to say something. */
const WARN_AT = 0.8
