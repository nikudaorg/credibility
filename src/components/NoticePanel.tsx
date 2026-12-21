import type { ReactNode } from 'react'

export function NoticePanel({ label, children }: { label: string; children: ReactNode }) {
  return (
    <aside className="notice">
      <p className="notice__label">{label}</p>
      {children}
    </aside>
  )
}
