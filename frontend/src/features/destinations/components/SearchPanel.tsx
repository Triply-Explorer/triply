import { type KeyboardEvent, type ReactNode, type Ref, useRef } from 'react'
import { CloseIcon, SearchIcon } from '../../../components/icons.tsx'
import { ALL_COUNTRIES, normalizeText } from '../filtering.ts'
import type { CountryOption } from '../types.ts'

/** The backend accepts search texts of up to 100 characters. */
const MAX_QUERY_LENGTH = 100
const MAX_COUNTRY_MATCHES = 5
const SEARCH_INPUT_ID = 'destination-search'
const PANEL_ID = 'search-results-panel'

interface SearchPanelProps {
  query: string
  countryCode: string
  countryOptions: CountryOption[]
  countriesStatus: 'loading' | 'ready' | 'error'
  open: boolean
  heading: string
  headingRef: Ref<HTMLHeadingElement>
  /** Screen-reader status line ("Showing 1–24 of 128 destinations"). */
  status: string
  /** The results area: list, skeleton, empty or error state, and pagination. */
  children: ReactNode
  notice?: ReactNode
  /** The results filter: every destination, or only the user's saved places. */
  scope?: { saved: boolean; savedCount: number | null; onChange: (saved: boolean) => void }
  onQueryChange: (query: string) => void
  onCountryChange: (code: string) => void
  onCountryResult: (code: string) => void
  onRetryCountries: () => void
  onOpenChange: (open: boolean) => void
}

/** Countries whose name matches the typed text (Turkish and accented letters ignored). */
function matchCountries(query: string, options: CountryOption[]): CountryOption[] {
  const text = normalizeText(query)
  if (text.length < 2) return []
  const starts: CountryOption[] = []
  const contains: CountryOption[] = []
  for (const option of options) {
    const name = normalizeText(option.name)
    if (name.startsWith(text)) starts.push(option)
    else if (name.includes(` ${text}`)) contains.push(option)
  }
  return [...starts, ...contains].slice(0, MAX_COUNTRY_MATCHES)
}

/**
 * Explore's search (reference 2): a white pill at the top centre and an expandable results
 * panel below it on larger screens, a bottom sheet on phones. Typing or the search button
 * opens the results. Keyboard: ↓ from the search box moves into the results, ↑/↓ move
 * between them, Escape closes the panel and returns to the search box.
 */
function SearchPanel({
  query,
  countryCode,
  countryOptions,
  countriesStatus,
  open,
  heading,
  headingRef,
  status,
  children,
  notice,
  scope,
  onQueryChange,
  onCountryChange,
  onCountryResult,
  onRetryCountries,
  onOpenChange,
}: SearchPanelProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  const panelRef = useRef<HTMLElement>(null)
  const countryMatches = matchCountries(query, countryOptions)

  function resultButtons(): HTMLButtonElement[] {
    return [...(panelRef.current?.querySelectorAll<HTMLButtonElement>('[data-result]') ?? [])]
  }

  function handleInputKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      onOpenChange(true)
      // The panel may only render on this update: focus after it is in the DOM.
      requestAnimationFrame(() => resultButtons()[0]?.focus())
    } else if (event.key === 'Escape' && open) {
      event.preventDefault()
      onOpenChange(false)
    }
  }

  function handlePanelKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      onOpenChange(false)
      inputRef.current?.focus()
      return
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    const buttons = resultButtons()
    const index = buttons.findIndex((button) => button === document.activeElement)
    if (index === -1) return
    event.preventDefault()
    const next = event.key === 'ArrowDown' ? index + 1 : index - 1
    if (next < 0) inputRef.current?.focus()
    else buttons[Math.min(next, buttons.length - 1)]?.focus()
  }

  function handleClear() {
    onQueryChange('')
    inputRef.current?.focus()
  }

  return (
    <div className="search-dock pointer-events-none absolute inset-x-3 top-[calc(4.75rem+env(safe-area-inset-top))] z-30 flex flex-col items-center gap-2 sm:top-[max(5.75rem,14.5vh)]">
      <form
        data-earth-obstacle=""
        role="search"
        aria-label="Destinations"
        onSubmit={(event) => {
          event.preventDefault()
          onOpenChange(true)
        }}
        className="enter-fade-up pointer-events-auto flex h-13 w-full max-w-[36rem] items-center gap-2 rounded-full bg-white pr-2 pl-6 text-navy shadow-[0_14px_36px_-10px_rgb(0_0_0/0.55)] ring-1 ring-white/60 backdrop-blur-md focus-within:ring-2 focus-within:ring-brand sm:w-[min(36rem,38vw)] sm:min-w-[24rem]"
      >
        <label htmlFor={SEARCH_INPUT_ID} className="sr-only">
          Search countries and cities
        </label>
        <input
          ref={inputRef}
          id={SEARCH_INPUT_ID}
          type="search"
          value={query}
          onChange={(event) => {
            onQueryChange(event.target.value)
            onOpenChange(true)
          }}
          onKeyDown={handleInputKeyDown}
          placeholder="Search any destination"
          maxLength={MAX_QUERY_LENGTH}
          autoComplete="off"
          aria-controls={PANEL_ID}
          className="h-full min-w-0 flex-1 bg-transparent text-[1.0625rem] font-medium text-navy placeholder:text-slate focus:outline-none [&::-webkit-search-cancel-button]:appearance-none"
        />
        {query !== '' && (
          <button
            type="button"
            onClick={handleClear}
            className="flex size-9 shrink-0 items-center justify-center rounded-full text-slate hover:bg-sky-light hover:text-navy"
          >
            <CloseIcon className="size-4" />
            <span className="sr-only">Clear search</span>
          </button>
        )}
        <button
          type="submit"
          aria-controls={PANEL_ID}
          aria-expanded={open}
          className="flex size-10 shrink-0 items-center justify-center rounded-full text-brand transition-colors hover:bg-brand-soft hover:text-brand-hover"
        >
          <SearchIcon className="size-6" strokeWidth="2.4" />
          <span className="sr-only">Show destination results</span>
        </button>
      </form>

      <section
        ref={panelRef}
        id={PANEL_ID}
        data-earth-obstacle=""
        aria-labelledby="results-heading"
        hidden={!open}
        onKeyDown={handlePanelKeyDown}
        className="enter-fade pointer-events-auto fixed inset-x-0 bottom-0 z-30 flex max-h-[62dvh] flex-col gap-3 overflow-y-auto rounded-t-3xl bg-white p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] text-navy shadow-[0_-8px_30px_rgb(7_29_64/0.2)] sm:static sm:max-h-[calc(100dvh-max(5.75rem,14.5vh)-5.5rem)] sm:w-[min(36rem,38vw)] sm:min-w-[24rem] sm:rounded-3xl sm:pb-4 sm:shadow-card"
      >
        <div className="flex items-center justify-between gap-3">
          <h2
            id="results-heading"
            ref={headingRef}
            tabIndex={-1}
            className="text-base font-bold text-navy"
          >
            {heading}
          </h2>
          <button
            type="button"
            onClick={() => {
              onOpenChange(false)
              inputRef.current?.focus()
            }}
            className="flex h-9 shrink-0 items-center gap-1 rounded-full px-3 text-sm font-semibold text-ink-muted hover:bg-sky-light hover:text-navy"
          >
            Close<span className="sr-only"> results</span>
          </button>
        </div>

        {scope !== undefined && (
          <div
            role="group"
            aria-label="Show"
            className="grid grid-cols-2 gap-1 rounded-full bg-sky-light/70 p-1"
          >
            {[false, true].map((saved) => {
              const active = scope.saved === saved
              return (
                <button
                  key={String(saved)}
                  type="button"
                  aria-pressed={active}
                  onClick={() => scope.onChange(saved)}
                  className={`h-9 rounded-full text-sm font-semibold transition-colors ${
                    active ? 'bg-white text-navy shadow-sm' : 'text-ink-muted hover:text-navy'
                  }`}
                >
                  {saved ? 'Saved places' : 'All destinations'}
                  {saved && scope.savedCount !== null && (
                    <span className="ml-1.5 text-ink-muted tabular-nums">{scope.savedCount}</span>
                  )}
                </button>
              )
            })}
          </div>
        )}

        <div className="flex flex-col gap-1">
          <label htmlFor="destination-country" className="text-xs font-medium text-ink-muted">
            Country
          </label>
          <select
            id="destination-country"
            value={countryCode}
            onChange={(event) => onCountryChange(event.target.value)}
            aria-busy={countriesStatus === 'loading'}
            aria-describedby={countriesStatus === 'error' ? 'destination-country-error' : undefined}
            className="h-10 w-full rounded-xl border border-ink/15 bg-white px-3 text-sm text-navy"
          >
            <option value={ALL_COUNTRIES}>All countries</option>
            {countriesStatus === 'loading' && (
              <option value="loading" disabled>
                Loading countries…
              </option>
            )}
            {countryOptions.map((country) => (
              <option key={country.code} value={country.code}>
                {country.name}
              </option>
            ))}
          </select>
          {countriesStatus === 'error' && (
            <p
              id="destination-country-error"
              className="flex flex-wrap items-center gap-x-2 text-sm text-ink-muted"
            >
              Countries could not be loaded.
              <button
                type="button"
                onClick={onRetryCountries}
                className="font-medium text-accent underline underline-offset-2 hover:text-accent-strong"
              >
                Try again
              </button>
            </p>
          )}
        </div>

        {countryMatches.length > 0 && (
          <div className="flex flex-col gap-1">
            <h3 className="text-xs font-medium tracking-wide text-ink-muted uppercase">
              Countries
            </h3>
            <ul className="flex flex-col">
              {countryMatches.map((country) => (
                <li key={country.code}>
                  <button
                    type="button"
                    data-result=""
                    onClick={() => onCountryResult(country.code)}
                    className="flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left hover:bg-sky-light"
                  >
                    <span className="text-sm font-medium text-ink">{country.name}</span>
                    <span className="text-xs text-ink-muted">Show on the globe</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

        <p role="status" className="min-h-5 text-sm text-ink-muted">
          {status}
        </p>
        {notice}
        {children}
      </section>
    </div>
  )
}

export default SearchPanel
