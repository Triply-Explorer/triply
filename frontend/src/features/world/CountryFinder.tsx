import { type KeyboardEvent, useId, useMemo, useState } from 'react'
import { SearchIcon } from '../../components/icons.tsx'
import type { CountryOption } from '../destinations/types.ts'

const MAX_RESULTS = 8

/** Lower case, without accents: "Côte d’Ivoire" is found by "cote". */
const fold = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()

/**
 * Find a country on the map by name: a combobox (WAI-ARIA 1.2 pattern) over TRIPLY's list of
 * countries. Picking one opens its panel, exactly like a click on the map, so every country can
 * also be reached from the keyboard. Names starting with the query come first.
 */
export function CountryFinder({
  countries,
  stamped,
  onPick,
  describedBy,
  className = '',
}: {
  countries: CountryOption[]
  /** Stamped country codes (shown as such in the results). */
  stamped: ReadonlyMap<string, string>
  onPick: (code: string, name: string) => void
  /** The id of a help text for the field. */
  describedBy?: string
  className?: string
}) {
  const id = useId()
  const listId = `${id}-list`
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)

  const folded = useMemo(
    () => countries.map((country) => ({ country, key: fold(country.name) })),
    [countries],
  )
  const term = fold(query)
  const results = useMemo(() => {
    if (term === '') return []
    const starts: CountryOption[] = []
    const contains: CountryOption[] = []
    for (const { country, key } of folded) {
      if (key.startsWith(term)) starts.push(country)
      else if (key.includes(term)) contains.push(country)
    }
    return [...starts, ...contains].slice(0, MAX_RESULTS)
  }, [folded, term])
  const expanded = open && term !== ''
  const current = Math.min(active, Math.max(0, results.length - 1))

  function pick(country: CountryOption) {
    onPick(country.code, country.name)
    setQuery('')
    setOpen(false)
    setActive(0)
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      if (!expanded) return setOpen(true)
      if (results.length === 0) return
      const step = event.key === 'ArrowDown' ? 1 : -1
      setActive((current + step + results.length) % results.length)
    } else if (event.key === 'Enter') {
      const country = results[current]
      if (expanded && country !== undefined) {
        event.preventDefault()
        pick(country)
      }
    } else if (event.key === 'Escape') {
      if (expanded) {
        event.preventDefault()
        event.stopPropagation()
        setOpen(false)
      } else if (query !== '') setQuery('')
    }
  }

  return (
    <div className={`relative ${className}`}>
      <label htmlFor={`${id}-input`} className="sr-only">
        Find a country on the map
      </label>
      <SearchIcon
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-[#9AAAC0]"
        strokeWidth="2.4"
      />
      <input
        id={`${id}-input`}
        type="text"
        role="combobox"
        autoComplete="off"
        spellCheck={false}
        aria-autocomplete="list"
        aria-describedby={describedBy}
        aria-expanded={expanded}
        aria-controls={listId}
        aria-activedescendant={
          expanded && results.length > 0 ? `${id}-option-${current}` : undefined
        }
        placeholder="Find a country…"
        value={query}
        onChange={(event) => {
          setQuery(event.target.value)
          setActive(0)
          setOpen(true)
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={onKeyDown}
        className="mw-field h-11 w-full rounded-full pr-4 pl-10 text-sm"
      />
      <div
        className={`mw-panel absolute inset-x-0 top-[calc(100%+0.5rem)] z-30 overflow-hidden rounded-[1.2rem] p-1.5 ${
          expanded ? '' : 'hidden'
        }`}
      >
        <ul id={listId} role="listbox" aria-label="Countries">
          {results.map((country, index) => {
            const isStamped = stamped.has(country.code)
            return (
              <li
                key={country.code}
                id={`${id}-option-${index}`}
                role="option"
                aria-selected={index === current}
                // Keeps the focus in the field, so the click lands before the list closes.
                onMouseDown={(event) => event.preventDefault()}
                onMouseMove={() => setActive(index)}
                onClick={() => pick(country)}
                className={`flex cursor-pointer items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-sm ${
                  index === current ? 'bg-white/10 text-white' : 'text-[#C9D3E1]'
                }`}
              >
                <span className="truncate">{country.name}</span>
                {isStamped && (
                  <span className="shrink-0 text-[0.6rem] font-extrabold tracking-[0.16em] text-[#FFB27A] uppercase">
                    Stamped
                  </span>
                )}
              </li>
            )
          })}
        </ul>
        {results.length === 0 && (
          <p className="px-3 py-2.5 text-sm text-[#9AAAC0]">No country matches “{query.trim()}”.</p>
        )}
      </div>
      <p role="status" className="sr-only">
        {expanded
          ? results.length === 0
            ? 'No matching countries'
            : `${results.length} ${results.length === 1 ? 'country' : 'countries'} found`
          : ''}
      </p>
    </div>
  )
}
