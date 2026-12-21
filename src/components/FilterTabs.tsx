'use client'

export interface FilterTab<T extends string> {
  label: string
  value: T
  count?: number
}

export function FilterTabs<T extends string>({
  tabs,
  active,
  onChange,
  ariaLabel,
}: {
  tabs: FilterTab<T>[]
  active: T
  onChange: (value: T) => void
  ariaLabel: string
}) {
  return (
    <div className="filters" role="group" aria-label={ariaLabel}>
      {tabs.map((tab) => (
        <button
          key={tab.value}
          type="button"
          className="filters__tab"
          aria-pressed={tab.value === active}
          onClick={() => onChange(tab.value)}
        >
          {tab.label}
          {tab.count !== undefined && (
            <span className="filters__count" aria-label={`${tab.count} cases`}>
              {tab.count}
            </span>
          )}
        </button>
      ))}
    </div>
  )
}
