'use client'

import Link from 'next/link'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { CaseRevision, HistoryEvent } from '../data/types'
import { formatDate, formatTime } from '../lib/format'

/**
 * The case history, as a board rather than a list.
 *
 * Read left to right, oldest first, and opened at the right-hand end — which
 * is the reverse of the reading order the vertical list used, and deliberate.
 * A stacked list has no direction of its own, so it had to be inverted to put
 * the latest step first; a rail does, and inverting *that* would put an
 * archive's chronology backwards to save one gesture. Instead the view starts
 * where the case currently stands and the earlier steps are to the left,
 * where a reader already expects the past to be.
 *
 * Author-comment entries are kept in the stored log and left off the board.
 * An author revising their own comment is their speech changing, not the
 * case's state changing, and a run of them buries the steps that are. Their
 * *position* — confirmed, rejected, withdrawn — is a state change, and stays.
 *
 * Panning is interpolated toward a target rather than applied directly, which
 * is what gives a board its weight; a drag carries a little momentum past the
 * release. Both collapse to instant under prefers-reduced-motion.
 */

const MIN_ZOOM = 0.5
const MAX_ZOOM = 1.6
const ZOOM_STEP = 1.25
/** Matches --board-grid in the stylesheet: the unscaled grid pitch, in px. */
const GRID = 26
/** How much of the gap the view closes each frame. Higher reads as lighter. */
const EASING = 0.2
/** Momentum carried past a release, as a multiple of the last frame's velocity. */
const MOMENTUM = 14

interface Point {
  x: number
  y: number
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

function EventCard({ event, index }: { event: HistoryEvent; index: number }) {
  const [open, setOpen] = useState(false)
  const time = formatTime(event.date)
  const detail = event.detail ?? ''
  const long = detail.length > 190

  return (
    <li
      className="board__node"
      data-side={index % 2 === 0 ? 'below' : 'above'}
      data-kind={event.kind ?? 'administrative'}
      data-sealed={event.sealed || undefined}
    >
      <span className="board__mark" aria-hidden="true" />
      <p className="board__when">
        <span className="board__date">{formatDate(event.date)}</span>
        {time && <span className="board__time">{time}</span>}
      </p>
      <article className="board__card" data-open={open || undefined}>
        <p className="board__actor">
          {event.sealed ? `${event.actor} · authenticated` : event.actor}
        </p>
        <h3 className="board__title">{event.title}</h3>
        {detail && <p className="board__detail">{detail}</p>}
        {long && (
          <button
            type="button"
            className="board__more"
            aria-expanded={open}
            onClick={() => setOpen((wasOpen) => !wasOpen)}
          >
            {open ? 'Less' : 'More'}
          </button>
        )}
        {event.links && event.links.length > 0 && (
          <ul className="board__links">
            {event.links.map((link) => (
              <li key={link.url}>
                {link.url.startsWith('/') ? (
                  <Link href={link.url}>{link.label}</Link>
                ) : (
                  <a href={link.url} rel="noreferrer">
                    {link.label} ↗
                  </a>
                )}
              </li>
            ))}
          </ul>
        )}
      </article>
    </li>
  )
}

/**
 * Superseded interpretation wording, as a card on the same rail.
 *
 * The case already holds this text in `revisions`; what changed is only
 * where it reads from. A standing "Superseded wording" section displayed the
 * old text as an exhibit of its own, permanently open, above the history that
 * explained it — which is the scarlet-letter shape, not the archive's. Here
 * it sits at the moment the replacement happened, closed by default, and a
 * reader who opens it is told in the same breath that this is deprecated
 * wording kept in the case history, not the current interpretation.
 */
function RevisionCard({ revision, index }: { revision: CaseRevision; index: number }) {
  const [open, setOpen] = useState(false)
  return (
    <li
      className="board__node"
      data-side={index % 2 === 0 ? 'below' : 'above'}
      data-kind="administrative"
    >
      <span className="board__mark" aria-hidden="true" />
      <p className="board__when">
        <span className="board__date">{formatDate(revision.date)}</span>
      </p>
      <article className="board__card" data-open={open || undefined}>
        <p className="board__actor">Case history</p>
        <h3 className="board__title">Interpretation superseded</h3>
        <p className="board__detail">
          Why it was replaced: {revision.supersededBecause} A published case is
          never silently rewritten, so the replaced wording is kept here in
          full.
        </p>
        <button
          type="button"
          className="board__more"
          aria-expanded={open}
          onClick={() => setOpen((wasOpen) => !wasOpen)}
        >
          {open ? 'Hide the superseded wording' : 'Show the superseded wording'}
        </button>
        {open && (
          <>
            <p className="board__detail">
              Deprecated wording, retained only in the case history. It has
              been replaced and is not the current interpretation of this case.
            </p>
            <p className="board__detail">“{revision.interpretation}”</p>
            {revision.criteria.length > 0 && (
              <p className="board__detail">
                {revision.criteria
                  .map((criterion) => `— ${criterion}`)
                  .join('\n')}
              </p>
            )}
            {revision.deadline && (
              <p className="board__detail">
                Deadline as then published: {formatDate(revision.deadline)}
              </p>
            )}
          </>
        )}
      </article>
    </li>
  )
}

/** One position on the rail: a history entry, or superseded wording filed at its date. */
type TrackItem =
  | { kind: 'event'; sort: string; event: HistoryEvent }
  | { kind: 'revision'; sort: string; revision: CaseRevision }

export function HistoryTimeline({
  events,
  revisions = [],
}: {
  events: HistoryEvent[]
  /** Superseded interpretations, shown in chronological place on the rail. */
  revisions?: CaseRevision[]
}) {
  const shownEvents = events.filter((event) => event.kind !== 'author-comment')
  // Revisions carry a bare date while the entry that created one carries a
  // full instant, so a plain date sort would file the wording *before* the
  // withdrawal or re-review it belongs to. The `T~` suffix sorts a revision
  // after every instant on its day — in code-unit order '~' compares above
  // any digit, which is why the comparator below is `<`/`>` rather than
  // localeCompare, whose collation makes no such promise about punctuation —
  // and so puts the wording just after the step that superseded it. The sort
  // is stable, so entries sharing a date keep their recorded order.
  const shown: TrackItem[] = [
    ...shownEvents.map((event) => ({ kind: 'event' as const, sort: event.date, event })),
    ...revisions.map((revision) => ({
      kind: 'revision' as const,
      sort: `${revision.date}T~`,
      revision,
    })),
  ].sort((a, b) => (a.sort < b.sort ? -1 : a.sort > b.sort ? 1 : 0))

  const viewportRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLDivElement>(null)
  /** Where the view is now, where it is heading, and how fast it was moving. */
  const view = useRef<Point>({ x: 0, y: 0 })
  const target = useRef<Point>({ x: 0, y: 0 })
  const velocity = useRef<Point>({ x: 0, y: 0 })
  const zoom = useRef(1)
  const frame = useRef<number | null>(null)
  const [zoomLabel, setZoomLabel] = useState(1)

  const instant = useCallback(
    () =>
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    [],
  )

  /**
   * Sizes, cached. The pan loop needs them on every frame, and reading
   * offsetWidth there would force a layout between each transform write.
   * They are zoom-independent — a transform does not change layout — so this
   * only has to be refreshed when the viewport or the content itself changes.
   */
  const size = useRef({ content: { x: 0, y: 0 }, viewport: { x: 0, y: 0 } })

  const measure = useCallback(() => {
    const viewport = viewportRef.current
    const canvas = canvasRef.current
    if (!viewport || !canvas) return
    size.current = {
      content: { x: canvas.offsetWidth, y: canvas.offsetHeight },
      viewport: { x: viewport.clientWidth, y: viewport.clientHeight },
    }
  }, [])

  /** Keep the content reachable: pan freely inside its own bounds, not past them. */
  const bounds = useCallback((): { x: [number, number]; y: [number, number] } => {
    const { content, viewport } = size.current
    const spanX = content.x * zoom.current - viewport.x
    const spanY = content.y * zoom.current - viewport.y
    return {
      x: spanX > 0 ? [-spanX, 0] : [-spanX / 2, -spanX / 2],
      y: spanY > 0 ? [-spanY, 0] : [-spanY / 2, -spanY / 2],
    }
  }, [])

  const paint = useCallback(() => {
    const viewport = viewportRef.current
    const canvas = canvasRef.current
    if (!viewport || !canvas) return
    const { x, y } = view.current
    canvas.style.transform = `translate3d(${x}px, ${y}px, 0) scale(${zoom.current})`
    // The grid belongs to the surface, not the content: it pans and scales
    // with the board so the cards read as sitting on it rather than over it.
    const pitch = GRID * zoom.current
    viewport.style.backgroundSize = `${pitch}px ${pitch}px`
    viewport.style.backgroundPosition = `${x}px ${y}px`
  }, [])

  /** Ease toward the target, shedding momentum, until the gap stops mattering. */
  const settle = useCallback(() => {
    if (frame.current !== null) return
    const step = () => {
      const limits = bounds()
      target.current = {
        x: clamp(target.current.x, limits.x[0], limits.x[1]),
        y: clamp(target.current.y, limits.y[0], limits.y[1]),
      }
      const dx = target.current.x - view.current.x
      const dy = target.current.y - view.current.y
      if (Math.abs(dx) < 0.4 && Math.abs(dy) < 0.4) {
        view.current = { ...target.current }
        paint()
        frame.current = null
        return
      }
      view.current = { x: view.current.x + dx * EASING, y: view.current.y + dy * EASING }
      paint()
      frame.current = requestAnimationFrame(step)
    }
    frame.current = requestAnimationFrame(step)
  }, [bounds, paint])

  const panTo = useCallback(
    (next: Point) => {
      target.current = next
      if (instant()) {
        const limits = bounds()
        view.current = {
          x: clamp(next.x, limits.x[0], limits.x[1]),
          y: clamp(next.y, limits.y[0], limits.y[1]),
        }
        target.current = { ...view.current }
        paint()
        return
      }
      settle()
    },
    [bounds, instant, paint, settle],
  )

  const panBy = useCallback(
    (dx: number, dy: number) => panTo({ x: target.current.x + dx, y: target.current.y + dy }),
    [panTo],
  )

  /** Zoom about a point in viewport coordinates, so the thing under it stays put. */
  const zoomAbout = useCallback(
    (factor: number, at?: Point) => {
      const viewport = viewportRef.current
      if (!viewport) return
      const previous = zoom.current
      const next = clamp(previous * factor, MIN_ZOOM, MAX_ZOOM)
      if (next === previous) return
      const anchor = at ?? { x: viewport.clientWidth / 2, y: viewport.clientHeight / 2 }
      const ratio = next / previous
      zoom.current = next
      setZoomLabel(next)
      // Zoom is applied to the live view, not eased: an anchored zoom that
      // lags its anchor slides the content out from under the cursor.
      view.current = {
        x: anchor.x - (anchor.x - view.current.x) * ratio,
        y: anchor.y - (anchor.y - view.current.y) * ratio,
      }
      const limits = bounds()
      view.current = {
        x: clamp(view.current.x, limits.x[0], limits.x[1]),
        y: clamp(view.current.y, limits.y[0], limits.y[1]),
      }
      target.current = { ...view.current }
      paint()
    },
    [bounds, paint],
  )

  /** Open at the newest end — the case as it currently stands. */
  useLayoutEffect(() => {
    measure()
    const limits = bounds()
    view.current = { x: limits.x[0], y: limits.y[1] }
    target.current = { ...view.current }
    paint()
  }, [bounds, measure, paint, shown.length])

  useEffect(() => () => {
    if (frame.current !== null) cancelAnimationFrame(frame.current)
  }, [])

  /** A resize changes what "in bounds" means; without this the view can be left outside it. */
  useEffect(() => {
    const onResize = () => {
      measure()
      panTo(target.current)
    }
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [measure, panTo])

  /**
   * Wheel and trackpad.
   *
   * The board consumes a gesture only where it can actually act on it, and
   * says so by calling preventDefault — which is also what stops a two-finger
   * horizontal swipe being taken as browser back/forward, the default that
   * makes a horizontally-scrolling region hostile on a trackpad. Vertical is
   * consumed only while the board has vertical room to give (it has none until
   * you zoom in), so a reader can still scroll the page straight past.
   */
  useEffect(() => {
    const viewport = viewportRef.current
    if (!viewport) return
    const onWheel = (event: WheelEvent) => {
      // Ctrl/⌘ + wheel is zoom, and is also what a trackpad pinch reports.
      if (event.ctrlKey || event.metaKey) {
        event.preventDefault()
        const box = viewport.getBoundingClientRect()
        zoomAbout(event.deltaY < 0 ? ZOOM_STEP : 1 / ZOOM_STEP, {
          x: event.clientX - box.left,
          y: event.clientY - box.top,
        })
        return
      }
      // A sideways two-finger swipe is the board's, always — consumed whole,
      // which is also what stops the browser reading it as back/forward.
      if (Math.abs(event.deltaX) > Math.abs(event.deltaY)) {
        event.preventDefault()
        panBy(-event.deltaX, 0)
        return
      }
      // A downward one is the page's, unless the board is zoomed in far
      // enough to have somewhere vertical to go. Taking it unconditionally
      // would be the map-embed trap: a full-width block a reader cannot
      // scroll past without first steering the pointer around it.
      const limits = bounds()
      if (limits.y[0] === limits.y[1] || event.deltaY === 0) return
      event.preventDefault()
      panBy(0, -event.deltaY)
    }
    viewport.addEventListener('wheel', onWheel, { passive: false })
    return () => viewport.removeEventListener('wheel', onWheel)
    // shown.length is a dependency because the component renders nothing —
    // and so has no viewport to attach to — until there is a first entry.
  }, [bounds, panBy, zoomAbout, shown.length])

  /**
   * Drag to pan, with the last frame's velocity carried past the release.
   *
   * Tracked on `window` rather than on the viewport, and started only from
   * the board's surface — never from a card. Both follow from what a drag is
   * for in each place: on the grid it moves the board, and must keep moving it
   * while the pointer wanders outside the frame, ending wherever the button is
   * released; on a card it selects text, which is the ordinary thing to want
   * from a paragraph and is why `.board__card` is the only selectable region.
   */
  const dragging = useRef<{ pointerId: number; from: Point } | null>(null)
  const [panning, setPanning] = useState(false)

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    if ((event.target as HTMLElement).closest('.board__card')) return
    dragging.current = { pointerId: event.pointerId, from: { x: event.clientX, y: event.clientY } }
    velocity.current = { x: 0, y: 0 }
    setPanning(true)
    // Not a text selection, so don't let the browser start one from the grid.
    event.preventDefault()
  }

  useEffect(() => {
    if (!panning) return
    const onMove = (event: PointerEvent) => {
      const drag = dragging.current
      if (!drag || drag.pointerId !== event.pointerId) return
      const dx = event.clientX - drag.from.x
      const dy = event.clientY - drag.from.y
      drag.from = { x: event.clientX, y: event.clientY }
      velocity.current = { x: dx, y: dy }
      const limits = bounds()
      view.current = {
        x: clamp(view.current.x + dx, limits.x[0], limits.x[1]),
        y: clamp(view.current.y + dy, limits.y[0], limits.y[1]),
      }
      target.current = { ...view.current }
      paint()
    }
    const onUp = (event: PointerEvent) => {
      const drag = dragging.current
      if (!drag || drag.pointerId !== event.pointerId) return
      dragging.current = null
      setPanning(false)
      if (instant()) return
      panBy(velocity.current.x * MOMENTUM, velocity.current.y * MOMENTUM)
    }
    // A drag that leaves the page entirely — out of the browser window, into
    // another app — can never report its own release, so the pointer going
    // untrackable ends it where it was last seen.
    const onLost = () => {
      if (!dragging.current) return
      dragging.current = null
      setPanning(false)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onLost)
    window.addEventListener('blur', onLost)
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onLost)
      window.removeEventListener('blur', onLost)
    }
  }, [bounds, instant, panBy, paint, panning])

  const toStart = useCallback(() => panTo({ x: bounds().x[1], y: target.current.y }), [bounds, panTo])
  const toEnd = useCallback(() => panTo({ x: bounds().x[0], y: target.current.y }), [bounds, panTo])

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const stride = event.shiftKey ? 480 : 140
    const moves: Record<string, () => void> = {
      ArrowLeft: () => panBy(stride, 0),
      ArrowRight: () => panBy(-stride, 0),
      ArrowUp: () => panBy(0, stride),
      ArrowDown: () => panBy(0, -stride),
      Home: toStart,
      End: toEnd,
      '+': () => zoomAbout(ZOOM_STEP),
      '=': () => zoomAbout(ZOOM_STEP),
      '-': () => zoomAbout(1 / ZOOM_STEP),
    }
    const move = moves[event.key]
    if (!move) return
    event.preventDefault()
    move()
  }

  /** Tabbing to a link inside a card brings that card into view. */
  const onFocus = (event: React.FocusEvent<HTMLDivElement>) => {
    const viewport = viewportRef.current
    const node = (event.target as HTMLElement).closest('.board__node')
    if (!viewport || !(node instanceof HTMLElement)) return
    const left = node.offsetLeft * zoom.current + target.current.x
    const right = left + node.offsetWidth * zoom.current
    const margin = 32
    if (left < margin) panBy(margin - left, 0)
    else if (right > viewport.clientWidth - margin) panBy(viewport.clientWidth - margin - right, 0)
  }

  if (shown.length === 0) return null

  return (
    <figure className="board">
      <div
        className="board__viewport"
        ref={viewportRef}
        role="group"
        tabIndex={0}
        aria-label="Case history — drag or use the arrow keys to move along it"
        data-panning={panning || undefined}
        onPointerDown={onPointerDown}
        onKeyDown={onKeyDown}
        onFocus={onFocus}
      >
        <div className="board__canvas" ref={canvasRef}>
          <ol className="board__track">
            {shown.map((item, index) =>
              item.kind === 'event' ? (
                <EventCard
                  event={item.event}
                  index={index}
                  key={`${item.sort}-${index}`}
                />
              ) : (
                <RevisionCard
                  revision={item.revision}
                  index={index}
                  key={`${item.sort}-${index}`}
                />
              ),
            )}
          </ol>
        </div>
      </div>
      <figcaption className="board__bar">
        <span className="board__count">
          {shown.length} {shown.length === 1 ? 'entry' : 'entries'}, oldest first
        </span>
        <span className="board__jump">
          <button type="button" onClick={toStart} aria-label="Jump to the first entry">
            ⇤
          </button>
          <button type="button" onClick={toEnd} aria-label="Jump to the latest entry">
            ⇥
          </button>
        </span>
        <span className="board__zoom">
          <button
            type="button"
            onClick={() => zoomAbout(1 / ZOOM_STEP)}
            disabled={zoomLabel <= MIN_ZOOM}
            aria-label="Zoom out"
          >
            −
          </button>
          <span className="board__level u-num">{Math.round(zoomLabel * 100)}%</span>
          <button
            type="button"
            onClick={() => zoomAbout(ZOOM_STEP)}
            disabled={zoomLabel >= MAX_ZOOM}
            aria-label="Zoom in"
          >
            +
          </button>
        </span>
      </figcaption>
    </figure>
  )
}
