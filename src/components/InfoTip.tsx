'use client'

import { useId, useRef, useState, type ReactNode } from 'react'

/**
 * A note that earns its place only when asked for.
 *
 * These explanations are load-bearing — they are what stops a reading being
 * mistaken for a claim about what the author meant — but they are read once,
 * not on every visit, and set as standing body copy they pushed the actual
 * record down the page. Behind a mark, the record leads and the explanation
 * is one hover away.
 *
 * Open on hover, on focus, and on click. Hover alone is a mouse-only
 * affordance: it is unreachable by keyboard and it does not exist on touch,
 * where the same tap would otherwise do nothing at all. The bubble stays in
 * the DOM and stays referenced by `aria-describedby`, so a screen reader
 * announces it with the heading regardless of what is visible.
 *
 * Every handler sits on the wrapper rather than the trigger, because the
 * bubble has to be reachable. Pointer and focus events both leave the trigger
 * the moment you move toward the bubble's own content, so a trigger-scoped
 * handler closes the thing you were reaching for — taking the protocol link
 * inside it with it, and putting that link permanently out of keyboard reach.
 * Both events bubble from descendants, so the wrapper sees the pointer or the
 * focus as still inside for as long as it really is. The gap between mark and
 * bubble is bridged in CSS; without that, crossing it counts as leaving.
 */
export function InfoTip({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  // Escape hands focus back to the mark, and that focus would otherwise
  // reopen what Escape just closed. Set across the synchronous focus() call
  // only, so an ordinary focus still opens the tip.
  const reopenOnFocus = useRef(true)
  const id = useId()

  return (
    <span
      className="infotip"
      onPointerEnter={() => setOpen(true)}
      onPointerLeave={() => setOpen(false)}
      onFocus={() => {
        if (reopenOnFocus.current) setOpen(true)
      }}
      onBlur={(event) => {
        // Focus moving from the mark to the link inside the bubble is still
        // focus within the tip. Closing on it would hide the link mid-tab.
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          setOpen(false)
        }
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !open) return
        // Focus may be on the link inside the bubble. Closing without moving
        // it would leave focus on an element that is now invisible and
        // unfocusable, which drops the user back to the top of the document.
        reopenOnFocus.current = false
        trigger.current?.focus()
        reopenOnFocus.current = true
        setOpen(false)
      }}
    >
      <button
        ref={trigger}
        type="button"
        className="infotip__trigger"
        aria-label={label}
        aria-expanded={open}
        aria-describedby={id}
        onClick={() => setOpen((wasOpen) => !wasOpen)}
      >
        <span aria-hidden="true">?</span>
      </button>
      <span className="infotip__bubble" role="tooltip" id={id} data-open={open || undefined}>
        {children}
      </span>
    </span>
  )
}
