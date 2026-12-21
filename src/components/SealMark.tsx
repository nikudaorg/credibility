const TICKS = Array.from({ length: 12 }, (_, i) => i * 30)

/**
 * The certification seal. Appears only where the platform is vouching for
 * something specific: confirmed cases, verified protocol links,
 * authenticated author actions.
 */
export function SealMark({ className = 'seal-mark' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 20 20"
      className={className}
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
    >
      <circle cx="10" cy="10" r="6.2" strokeWidth="1.4" />
      {TICKS.map((angle) => (
        <line
          key={angle}
          x1="10"
          y1="1.2"
          x2="10"
          y2="2.9"
          strokeWidth="1.4"
          transform={`rotate(${angle} 10 10)`}
        />
      ))}
      <path
        d="M7.4 10.3l1.9 1.9 3.3-4.1"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}
