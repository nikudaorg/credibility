import type { NextConfig } from 'next'
import { withSentryConfig } from '@sentry/nextjs'

const nextConfig: NextConfig = {
  /**
   * Two values the browser bundle needs and cannot otherwise reach.
   *
   * `VERCEL_ENV` and `VERCEL_GIT_COMMIT_SHA` are set by the platform without
   * the `NEXT_PUBLIC_` prefix, so they read as undefined in client code —
   * which would leave every browser error labelled 'development' and attached
   * to no release. Inlining them here at build time is what makes a preview
   * deployment's noise distinguishable from production's, and what lets a
   * fixed bug stop reporting instead of haunting the issue stream.
   *
   * An explicitly set value still wins, so a non-Vercel deployment can label
   * itself.
   */
  env: {
    NEXT_PUBLIC_SENTRY_ENVIRONMENT:
      process.env.NEXT_PUBLIC_SENTRY_ENVIRONMENT ?? process.env.VERCEL_ENV ?? 'development',
    NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA:
      process.env.NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA ?? process.env.VERCEL_GIT_COMMIT_SHA ?? '',
  },
}

/**
 * The Sentry build step: it uploads source maps so a stack trace names a
 * function in `src/` rather than a character offset in a minified chunk, and
 * it strips the maps from the client bundle afterwards so the site does not
 * serve its own sources to everyone.
 *
 * It is safe without credentials. `SENTRY_AUTH_TOKEN`, `SENTRY_ORG` and
 * `SENTRY_PROJECT` are read from the environment; with none of them set the
 * plugin skips the upload and the build succeeds, which is what keeps a fresh
 * clone and `npm run build` working for someone who has no Sentry account.
 */
export default withSentryConfig(nextConfig, {
  // Quiet on a developer's machine, verbose in CI where the log is the only
  // way to find out an upload was skipped.
  silent: !process.env.CI,

  // Covers the chunks Next.js emits outside the default upload scope, which
  // is where client component stack frames usually land.
  widenClientFileUpload: true,

  // Drops the SDK's own debug logging from the production bundle. This is
  // the SDK talking about itself — it has nothing to do with the Sentry Logs
  // that carry the case-activity feed, which are a runtime feature.
  //
  // Tracing is deliberately *not* tree-shaken alongside it, even though the
  // sample rate defaults to 0: the rate is read from an environment variable,
  // so removing the code would turn raising it into a no-op that looks like
  // a configuration problem.
  webpack: { treeshake: { removeDebugLogging: true } },

  /**
   * Client events are sent through this site's own origin rather than
   * straight to Sentry.
   *
   * Content blockers block requests to `*.sentry.io` by default, and they are
   * common in exactly the audience this site has. Without a tunnel the
   * browser-side reporting silently under-counts — and it under-counts most
   * for the most technical readers, which is the worst possible bias in an
   * error rate. The route is a normal path on this origin, so a blocklist has
   * nothing to match on.
   */
  tunnelRoute: '/monitoring',
})
