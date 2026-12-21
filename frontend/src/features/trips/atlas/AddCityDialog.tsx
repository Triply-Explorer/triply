import { useEffect, useId, useRef, useState } from 'react'
import { toApiError } from '../../../lib/api/client.ts'
import { fetchCountryOptions, fetchDestinations } from '../../destinations/api.ts'
import { ALL_COUNTRIES } from '../../destinations/filtering.ts'
import type { CountryOption, Destination } from '../../destinations/types.ts'
import { describeTripError } from '../api.ts'
import { useTrips } from '../tripsContext.ts'
import { type Trip, type TripDestination, canEditTrip, formatTripDates } from '../types.ts'
import { CloseIcon, PinIcon } from '../../../components/icons.tsx'

/**
 * "+ Add a City": search the real destinations (GET /destinations, optionally by country),
 * pick one, then pick the trip it joins (POST /trips/:id/destinations through the trips
 * context, so the map and the cards update at once). Only trips the user may edit (owner,
 * editor) are offered; with none, or on request, a new trip starts with the city.
 */
export function AddCityDialog({
  tripId,
  onAdded,
  onClose,
}: {
  /** Preselected trip (its "Add a city" button): the city is added to it directly. */
  tripId: string | null
  onAdded: (city: TripDestination) => void
  onClose: () => void
}) {
  const trips = useTrips()
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  const [query, setQuery] = useState('')
  const [country, setCountry] = useState(ALL_COUNTRIES)
  const [countries, setCountries] = useState<CountryOption[]>([])
  const [results, setResults] = useState<{ key: string; items: Destination[] } | null>(null)
  const [failed, setFailed] = useState<string | null>(null)
  const [city, setCity] = useState<Destination | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const editable = (trips.items ?? []).filter(canEditTrip)
  const preset = editable.find((trip) => trip.id === tripId) ?? null
  const searchKey = `${query.trim()}|${country}`
  const searching = (query.trim() !== '' || country !== ALL_COUNTRIES) && results?.key !== searchKey
  const shown = query.trim() === '' && country === ALL_COUNTRIES ? [] : (results?.items ?? [])

  useEffect(() => {
    const dialog = ref.current
    if (dialog === null) return
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    dialog.showModal()
    return () => {
      dialog.close()
      opener?.focus()
    }
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    fetchCountryOptions(controller.signal).then(
      (options) => setCountries([...options].sort((a, b) => a.name.localeCompare(b.name))),
      () => undefined,
    )
    return () => controller.abort()
  }, [])

  // Real search, debounced; an empty search shows nothing (no suggestions are invented).
  useEffect(() => {
    const text = query.trim()
    if (text === '' && country === ALL_COUNTRIES) return
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      fetchDestinations({ query: text, countryCode: country, page: 1 }, controller.signal).then(
        (page) => {
          setFailed(null)
          setResults({ key: `${text}|${country}`, items: page.items })
        },
        (caught: unknown) => {
          if (controller.signal.aborted) return
          setFailed(toApiError(caught).message)
          setResults({ key: `${text}|${country}`, items: [] })
        },
      )
    }, 250)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [query, country])

  async function addTo(trip: Trip, destination: Destination) {
    if (busy !== null) return
    setBusy(trip.id)
    setError(null)
    try {
      const link = await trips.addCity(trip.id, destination.id)
      onAdded(link)
      onClose()
    } catch (caught) {
      setError(describeTripError(toApiError(caught)))
      setBusy(null)
    }
  }

  function choose(destination: Destination) {
    setCity(destination)
    setError(null)
    if (preset !== null && !preset.destinations.some((stop) => stop.cityId === destination.id)) {
      void addTo(preset, destination)
    }
  }

  function newTrip(destination: Destination) {
    onClose()
    trips.openPlanner({ kind: 'create', destination })
  }

  return (
    <dialog
      ref={ref}
      aria-labelledby={`${id}-title`}
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
      className="ja-dialog pointer-events-auto m-auto max-h-[calc(100dvh-1.5rem)] w-[min(42rem,calc(100vw-1.5rem))] overflow-hidden rounded-[1.5rem] p-0 text-[#f3f6fb] shadow-[0_30px_80px_-20px_rgb(0_0_0/0.72)] backdrop:bg-navy/55 backdrop:backdrop-blur-sm"
    >
      <div className="relative flex flex-col overflow-hidden">
        <button
          type="button"
          onClick={onClose}
          className="absolute top-4 right-4 z-10 flex size-10 items-center justify-center rounded-full text-[#a9b7c9] transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200"
        >
          <CloseIcon className="size-5" />
          <span className="sr-only">Close</span>
        </button>
        <div className="flex items-center gap-3 border-b border-white/10 bg-white/[0.035] px-4 pt-3 pb-3 pr-16 sm:px-5">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-amber-300/10 text-amber-200 ring-1 ring-amber-100/15">
            <PinIcon className="size-5" />
          </span>
          <div className="min-w-0">
            <p className="mb-0.5 truncate text-sm font-semibold text-[#9eafc3]">
              {preset !== null ? preset.name : 'The atlas'}
            </p>
            <h2 id={`${id}-title`} className="text-xl font-black leading-tight tracking-tight sm:text-2xl">
            {city === null ? (
              'Add a city'
            ) : (
              `Add ${city.name}`
            )}
            </h2>
          </div>
        </div>

        <div className="max-h-[calc(100dvh-6rem)] overflow-y-auto px-4 py-4 sm:px-5">
        {city === null ? (
          <>
            <div className="flex flex-col gap-2 sm:flex-row">
              <label className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="text-xs font-bold text-[#b6c2d1]">City</span>
                <input
                  type="search"
                  autoFocus
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Search a city, e.g. Porto"
                  className="ja-input"
                />
              </label>
              <label className="flex flex-col gap-1 sm:w-44">
                <span className="text-xs font-bold text-[#b6c2d1]">Country</span>
                <select
                  value={country}
                  onChange={(event) => setCountry(event.target.value)}
                  className="ja-input"
                >
                  <option value={ALL_COUNTRIES}>All countries</option>
                  {countries.map((option) => (
                    <option key={option.code} value={option.code}>
                      {option.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="mt-2" aria-live="polite" aria-busy={searching}>
              {searching ? (
                <p className="ja-muted text-sm">Searching the atlas…</p>
              ) : failed !== null ? (
                <p className="text-sm text-rose-300">The search failed: {failed}</p>
              ) : shown.length === 0 ? (
                <p className="ja-muted text-sm">
                  {query.trim() === '' && country === ALL_COUNTRIES
                    ? 'Type a city or choose a country.'
                    : 'No destination matches this search.'}
                </p>
              ) : (
                <ul className="ja-results">
                  {shown.map((destination) => (
                    <li key={destination.id}>
                      <button type="button" onClick={() => choose(destination)}>
                        <span className="text-base font-semibold text-[#f3f6fb]">{destination.name}</span>
                        <span className="ja-muted text-xs">
                          {destination.country} · {destination.latitude.toFixed(2)}°,{' '}
                          {destination.longitude.toFixed(2)}°
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </>
        ) : (
          <div className="flex flex-col gap-4">
            <p className="ja-muted text-sm">
              {city.country} · {city.latitude.toFixed(2)}°, {city.longitude.toFixed(2)}°
            </p>
            {editable.length > 0 && (
              <>
                <p className="text-sm font-bold text-[#b6c2d1]">Which trip?</p>
                <ul className="flex flex-col gap-2">
                  {[...(preset ? [preset] : []), ...editable.filter((t) => t !== preset)].map(
                    (trip) => {
                      const added = trip.destinations.some((stop) => stop.cityId === city.id)
                      return (
                        <li key={trip.id} className="ja-trip-choice">
                          <span className="min-w-0">
                            <span className="block truncate font-semibold text-[#f3f6fb]">{trip.name}</span>
                            <span className="ja-muted text-xs">
                              {formatTripDates(trip)} · {trip.destinations.length}{' '}
                              {trip.destinations.length === 1 ? 'city' : 'cities'}
                            </span>
                          </span>
                          {added ? (
                            <span className="ja-muted text-xs font-bold">Already added</span>
                          ) : (
                            <button
                              type="button"
                              disabled={busy !== null}
                              onClick={() => void addTo(trip, city)}
                              className="ja-button-primary"
                            >
                              {busy === trip.id ? 'Adding…' : 'Add'}
                              <span className="sr-only"> to {trip.name}</span>
                            </button>
                          )}
                        </li>
                      )
                    },
                  )}
                </ul>
              </>
            )}
            {editable.length === 0 && (
              <p className="ja-muted text-sm">
                You have no trip you can edit yet. Start one with {city.name}.
              </p>
            )}
            {error !== null && (
              <p role="alert" className="text-sm text-rose-300">
                {error}
              </p>
            )}
            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                onClick={() => newTrip(city)}
                className={editable.length === 0 ? 'ja-button-primary' : 'ja-button'}
              >
                + New trip with {city.name}
              </button>
              <button type="button" onClick={() => setCity(null)} className="ja-button">
                Back to search
              </button>
            </div>
          </div>
        )}
        </div>
      </div>
    </dialog>
  )
}
