/**
 * Picks one year of completed journeys (or all of them). The map brings that year's cities and
 * routes forward and the timeline shows that year. Toggle buttons, so a screen reader hears
 * which one is on.
 */
export function YearFilter({
  years,
  year,
  onChange,
}: {
  /** Newest first. */
  years: string[]
  year: string | null
  onChange: (year: string | null) => void
}) {
  const chip = (on: boolean) =>
    `inline-flex h-9 shrink-0 items-center rounded-full px-3.5 text-[0.8rem] font-bold tabular-nums transition-colors ${
      on
        ? 'bg-[#FF9A52] text-[#1d1611] shadow-[0_8px_24px_-10px_rgb(244_119_33/0.9)]'
        : 'mw-stat text-[#C9D3E1] hover:text-white'
    }`
  return (
    <div
      role="group"
      aria-label="Show journeys from"
      className="-mx-1 flex [scrollbar-width:none] gap-1.5 overflow-x-auto px-1 pb-1"
    >
      <button
        type="button"
        aria-pressed={year === null}
        onClick={() => onChange(null)}
        className={chip(year === null)}
      >
        All years
      </button>
      {years.map((item) => (
        <button
          key={item}
          type="button"
          aria-pressed={year === item}
          onClick={() => onChange(year === item ? null : item)}
          className={chip(year === item)}
        >
          {item}
        </button>
      ))}
    </div>
  )
}
