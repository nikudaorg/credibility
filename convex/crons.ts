import { cronJobs } from 'convex/server'
import { internal } from './_generated/api'

/**
 * Every job here is on a wall-clock schedule, and none is on an interval.
 *
 * `crons.interval` measures from the deployment, so each push ran the whole
 * set immediately and then restarted their timers — which made deploying an
 * event that reads X, starts panels, and spends, on a cadence set by how
 * often someone happened to ship. A day of ordinary work could run the
 * compliance check a dozen times and the reread with it. A fixed UTC time
 * runs each job when it is due and at no other moment, so a deployment is
 * just a deployment.
 *
 * The times are staggered rather than stacked on the hour: nothing here is
 * heavy, but two jobs that both walk the case table have no reason to do it
 * in the same second, and a schedule with distinct minutes is one you can
 * read a log against.
 */
const crons = cronJobs()

// 03:35 and 15:35 UTC.
crons.cron(
  'X compliance check',
  '35 3,15 * * *',
  internal.complianceActions.startComplianceCheck,
  {},
)

// A case resolves by submitted evidence or by a scheduled review (the rules
// §7). This opens the scheduled ones: the panel sets each case's next review
// date, so a near-term prediction is looked at within days and a long-dated
// one within weeks, and a case whose outcome is already settled can resolve
// without waiting for its deadline. The deadline itself is never moved by any
// of this. Early UTC, so a review that opens overnight is on the queue by the
// time anyone reads it.
crons.daily(
  'scheduled case review',
  { hourUTC: 5, minuteUTC: 5 },
  internal.resolutions.checkReviews,
  {},
)

// The author's week to add to, sharpen, or take back the claim (the rules
// §5) has closed, so the panel reads the post and the conversation under it
// again. Four times a day rather than daily: the point of the reread is that
// it happens once the week is actually over, and a daily sweep would leave a
// reading standing on a partial week for up to a day longer than the rules
// say it does. It reads one index and spends nothing on the runs where
// nothing is due. 00:15, 06:15, 12:15 and 18:15 UTC.
crons.cron(
  'clarification window reread',
  '15 0,6,12,18 * * *',
  internal.interpretations.rereadAfterClarificationWindow,
  {},
)

/**
 * The only job here that changes nothing.
 *
 * Every case page and the rules promise a reply within one business day, and
 * nothing else in the system checks whether that happened — the review queue
 * is a page a person has to remember to open. This reads the queue and says
 * whether anything on it is overdue (`observability.ts`).
 *
 * Twice a day rather than daily: a check that runs once a day can be up to a
 * day late reporting a promise that is already broken, which is most of the
 * window it exists to protect. It is a read and a notification, so running it
 * more often costs nothing worth counting. 07:45 and 19:45 UTC — morning and
 * evening across European and American working hours, which is when someone
 * can act on what it says.
 */
crons.cron(
  'moderator queue check',
  '45 7,19 * * *',
  internal.observability.checkModeratorQueue,
  {},
)

export default crons
