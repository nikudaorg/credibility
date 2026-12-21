/**
 * A date on the record. Accepts either form the archive stores: a plain
 * YYYY-MM-DD (a deadline, a publication date) or a full ISO instant (a
 * history entry).
 *
 * The instant is read in UTC, not the reader's zone. A history entry stamped
 * at 23:40 UTC must not appear a day earlier to a reader west of Greenwich —
 * the entry's own time, printed beside it by formatTime, would then contradict
 * its date.
 */
export function formatDate(iso: string): string {
  const dateOnly = iso.length <= 10
  const date = new Date(dateOnly ? `${iso}T00:00:00` : iso)
  return date.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    ...(dateOnly ? {} : { timeZone: 'UTC' }),
  })
}

/**
 * The clock time on a history entry, to the minute, in UTC.
 *
 * UTC rather than the reader's zone because this is a record: two people
 * comparing the order of events on a case should read the same numbers, and a
 * timestamp that shifts with the viewer is not a citation. Returns null for
 * the date-only entries — seeded rows, and everything written before history
 * carried a time — so the caller shows a date with no invented midnight.
 */
export function formatTime(iso: string): string | null {
  if (iso.length <= 10) return null
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return null
  return `${date.toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'UTC',
  })} UTC`
}
