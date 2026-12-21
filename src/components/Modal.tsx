'use client'

import { useEffect, useRef, type ReactNode } from 'react'

/**
 * A dialog, on the platform's own element.
 *
 * `<dialog showModal()>` brings the whole set of behaviours a hand-rolled
 * overlay has to reimplement and usually gets wrong: focus moves in and is
 * trapped, the rest of the page goes inert to both pointer and screen reader,
 * Escape closes, and the backdrop is a real pseudo-element rather than a
 * stacked div. None of that is worth rewriting.
 *
 * Opened imperatively in an effect rather than by rendering an `open`
 * attribute, because only `showModal()` produces the modal behaviour — a
 * `<dialog open>` is a non-modal box that leaves the page behind it live.
 */
export function Modal({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean
  onClose: () => void
  title: string
  children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    if (open && !dialog.open) dialog.showModal()
    if (!open && dialog.open) dialog.close()
  }, [open])

  return (
    <dialog
      className="modal"
      ref={ref}
      aria-label={title}
      // Escape and the backdrop both route through the same close, so the
      // caller's state can never drift from what is on screen.
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
      onClick={(event) => {
        if (event.target === ref.current) onClose()
      }}
    >
      <div className="modal__panel">
        <div className="modal__head">
          <h2 className="modal__title">{title}</h2>
          <button
            type="button"
            className="modal__close"
            onClick={onClose}
            aria-label="Close"
          >
            <span aria-hidden="true">×</span>
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}
