import { ConvexError } from 'convex/values'
import { HOUR, RateLimiter } from '@convex-dev/rate-limiter'
import type { RunMutationCtx } from '@convex-dev/rate-limiter'
import { components } from '../_generated/api'

/**
 * Per-user (or per-submitter-handle) limits on the two ways someone can
 * write into the record without moderator involvement: logging a call and
 * proposing a resolution (the rules §2/§8). Token buckets so ordinary use
 * never notices this, but a script can't spam either channel.
 */
export const rateLimiter = new RateLimiter(components.rateLimiter, {
  submitCase: { kind: 'token bucket', rate: 5, period: HOUR, capacity: 8 },
  submitEvidence: { kind: 'token bucket', rate: 8, period: HOUR, capacity: 12 },
})

/**
 * Enforce a limit and throw in the app's own {code, message} shape (rather
 * than the component's {kind, name, retryAfter}) so the existing frontend
 * error handling — which reads err.data.message — shows something a person
 * can read instead of falling back to a generic message.
 */
export async function enforceRateLimit(
  ctx: RunMutationCtx,
  name: 'submitCase' | 'submitEvidence',
  key: string,
): Promise<void> {
  const status = await rateLimiter.limit(ctx, name, { key })
  if (!status.ok) {
    const minutes = Math.max(1, Math.ceil((status.retryAfter ?? 0) / 60_000))
    throw new ConvexError({
      code: 'RATE_LIMITED',
      message: `You've done this a lot in a short time. Try again in about ${minutes} minute${minutes === 1 ? '' : 's'}.`,
    })
  }
}
