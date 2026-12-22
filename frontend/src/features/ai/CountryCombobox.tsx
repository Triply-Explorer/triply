import { type KeyboardEvent, useEffect, useId, useMemo, useRef, useState } from 'react'
import { SearchIcon } from '../../components/icons.tsx'
import type { CountryOption } from '../destinations/types.ts'
import { filterCountries } from './countrySearch.ts'

/**
 * Searchable country picker (ARIA 1.2 combobox with a listbox popup). Typing filters the
 * list; arrows move, Enter picks, Escape closes; mouse and touch pick by tapping. Leaving the
 * field without picking keeps the current country.
 */
export function CountryCombobox({
  countries,
  value,
  disabled,
  onChange,
}: {
  /** null while loading. */
  countries: readonly CountryOption[] | null
  /** The selected country code, or '' for none. */
  value: string
  disabled: boolean
  onChange: (code: string) => void
}) {
  const id = useId()
  const listId = `${id}-list`
  const selected = countries?.find((country) => country.code === value) ?? null
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState<string | null>(null)
  const [active, setActive] = useState(0)
  const listRef = useRef<HTMLUListElement>(null)

  const matches = useMemo(() => filterCountries(countries ?? [], query ?? ''), [countries, query])
  const activeIndex = Math.min(active, matches.length - 1)
  const activeCountry = open && activeIndex >= 0 ? matches[activeIndex] : undefined
  const activeCode = activeCountry?.code ?? null

  // Keeps the highlighted option visible while moving with the arrow keys.
  useEffect(() => {
    if (activeCode === null) return
    listRef.current
      ?.querySelector<HTMLElement>(`[data-code="${CSS.escape(activeCode)}"]`)
      ?.scrollIntoView({ block: 'nearest' })
  }, [activeCode])

  function openList() {
    if (disabled || countries === null) return
    const index = selected === null ? 0 : Math.max(matches.indexOf(selected), 0)
    setActive(index)
    setOpen(true)
  }

  function close() {
    setOpen(false)
    setQuery(null)
  }

  function pick(country: CountryOption) {
    if (country.code !== value) onChange(country.code)
    close()
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    switch (event.key) {
      case 'ArrowDown':
      case 'ArrowUp': {
        event.preventDefault()
        if (!open) {
          openList()
          return
        }
        if (matches.length === 0) return
        const step = event.key === 'ArrowDown' ? 1 : -1
        setActive((activeIndex + step + matches.length) % matches.length)
        return
      }
      case 'Home':
      case 'End':
        if (!open || matches.length === 0) return
        event.preventDefault()
        setActive(event.key === 'Home' ? 0 : matches.length - 1)
        return
      case 'Enter':
        // Never submits the surrounding form from this field.
        event.preventDefault()
        if (open && activeCountry !== undefined) pick(activeCountry)
        else if (!open) openList()
        return
      case 'Escape':
        if (open || query !== null) {
          event.preventDefault()
          // Keeps the Triply AI dialog open: Escape only closes this list.
          event.stopPropagation()
          close()
        }
        return
      case 'Tab':
        if (open) close()
        return
      default:
        return
    }
  }

  const placeholder = countries === null ? 'Loading countries…' : 'Search a country…'

  const optionId = (code: string) => `${id}-opt-${code}`

  return (
    <div className="ai-field-row">
      <label htmlFor={`${id}-input`} className="ai-label">
        Country
      </label>
      <div className="ai-search">
        <SearchIcon className="ai-search-icon size-4" aria-hidden="true" />
        <input
          id={`${id}-input`}
          className="ai-input ai-input-search"
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={
            activeCountry === undefined ? undefined : optionId(activeCountry.code)
          }
          autoComplete="off"
          spellCheck={false}
          placeholder={placeholder}
          disabled={disabled || countries === null}
          value={query ?? selected?.name ?? ''}
          onFocus={openList}
          onClick={() => {
            if (!open) openList()
          }}
          onBlur={close}
          onKeyDown={onKeyDown}
          onChange={(event) => {
            setQuery(event.target.value)
            setActive(0)
            setOpen(true)
          }}
        />
        {open && (
          <ul
            ref={listRef}
            id={listId}
            role="listbox"
            aria-label="Countries"
            className="ai-results ai-results-scroll"
            // Keeps focus in the input so a tap or click picks before the blur closes the list.
            onMouseDown={(event) => event.preventDefault()}
          >
            {matches.map((country, index) => (
              <li
                key={country.code}
                id={optionId(country.code)}
                data-code={country.code}
                role="option"
                aria-selected={country.code === value}
                data-active={index === activeIndex || undefined}
                className="ai-option"
                onMouseMove={() => {
                  if (index !== activeIndex) setActive(index)
                }}
                onClick={() => pick(country)}
              >
                <span className="ai-result-name">{country.name}</span>
                {country.code === value && <span className="ai-option-check">Selected</span>}
              </li>
            ))}
            {matches.length === 0 && (
              <li className="ai-option-empty" role="presentation">
                {countries?.length === 0
                  ? 'Countries are unavailable right now.'
                  : `No country matches “${(query ?? '').trim()}”.`}
              </li>
            )}
          </ul>
        )}
      </div>
    </div>
  )
}
