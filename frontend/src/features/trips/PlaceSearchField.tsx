import { useEffect, useEffectEvent, useId, useState } from 'react'
import { PinSolidIcon, SearchIcon } from '../../components/icons.tsx'
import { ApiError } from '../../lib/api/client.ts'
import { useAuth } from '../auth/authContext.ts'
import { type PlaceResult, searchPlaces } from './planApi.ts'

/**
 * Search box for a stop's place (GET /places/search). Typing waits 350 ms before searching,
 * results near the chosen city come first, and picking one fills the stop's name, address and
 * coordinates. Hides itself when place search is not configured on the server (503).
 */
export function PlaceSearchField({
  near,
  onPick,
}: {
  /** Destination slug to search around, or null. */
  near: string | null
  onPick: (place: PlaceResult) => void
}) {
  const { withToken } = useAuth()
  const id = useId()
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<PlaceResult[]>([])
  const [state, setState] = useState<'idle' | 'searching' | 'done' | 'error' | 'unavailable'>(
    'idle',
  )

  const search = useEffectEvent((text: string, signal: AbortSignal) =>
    withToken((token) => searchPlaces(token, text, near, signal)),
  )

  useEffect(() => {
    const text = query.trim()
    if (text.length < 2) return
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      setState('searching')
      search(text, controller.signal).then(
        (found) => {
          if (controller.signal.aborted) return
          setResults(found)
          setState('done')
        },
        (caught: unknown) => {
          if (controller.signal.aborted) return
          setResults([])
          setState(caught instanceof ApiError && caught.status === 503 ? 'unavailable' : 'error')
        },
      )
    }, 350)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [query, near])

  if (state === 'unavailable') return null
  const showList = query.trim().length >= 2 && (state === 'done' || state === 'searching')

  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={`${id}-q`} className="tp-label text-xs font-bold text-navy">
        Find a place{' '}
        <span className="tp-muted font-normal text-ink-muted">
          (optional: fills name and address)
        </span>
      </label>
      <div className="relative">
        <SearchIcon className="tp-search-icon pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate" />
        <input
          id={`${id}-q`}
          type="search"
          maxLength={100}
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.preventDefault()
          }}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value)
            setResults([])
            setState('idle')
          }}
          placeholder="e.g. Galata Tower, a restaurant, an address"
          autoComplete="off"
          aria-controls={`${id}-list`}
          className="tp-field h-10 w-full rounded-xl border border-ink/15 bg-surface pr-3 pl-9 text-sm text-navy placeholder:text-slate focus:border-navy focus:outline-none"
        />
      </div>
      {state === 'error' && (
        <p className="tp-error text-xs text-rose-900">
          Search is not working right now; type the place by hand.
        </p>
      )}
      {showList && (
        <ul
          id={`${id}-list`}
          aria-live="polite"
          className="tp-results flex max-h-48 flex-col overflow-y-auto rounded-xl bg-surface ring-1 ring-ink/10"
        >
          {state === 'searching' && results.length === 0 && (
            <li className="tp-muted px-3 py-2 text-xs text-ink-muted">Searching…</li>
          )}
          {state === 'done' && results.length === 0 && (
            <li className="tp-muted px-3 py-2 text-xs text-ink-muted">No places found.</li>
          )}
          {results.map((place) => (
            <li key={place.id}>
              <button
                type="button"
                onClick={() => {
                  onPick(place)
                  setQuery('')
                  setResults([])
                  setState('idle')
                }}
                className="tp-result flex w-full items-start gap-2 px-3 py-2 text-left text-sm hover:bg-sky-light"
              >
                <PinSolidIcon className="mt-0.5 size-4 shrink-0 text-brand" />
                <span className="min-w-0">
                  <span className="tp-result-name block truncate font-bold text-navy">
                    {place.name}
                  </span>
                  {place.address !== null && (
                    <span className="tp-muted block truncate text-xs text-ink-muted">
                      {place.address}
                    </span>
                  )}
                </span>
              </button>
            </li>
          ))}
          <li className="tp-muted px-3 py-1 text-[0.65rem] text-ink-muted">
            © OpenStreetMap contributors · Geoapify
          </li>
        </ul>
      )}
    </div>
  )
}
