import { type FormEvent, useEffect, useId, useState } from 'react'
import { CloseIcon, SearchIcon, SparklesIcon } from '../../components/icons.tsx'
import { toApiError } from '../../lib/api/client.ts'
import { useAuth } from '../auth/authContext.ts'
import { fetchCountryOptions, fetchDestinations } from '../destinations/api.ts'
import { ALL_COUNTRIES } from '../destinations/filtering.ts'
import type { CountryOption, Destination } from '../destinations/types.ts'
import {
  type AiPreferences,
  cleanPreferences,
  type CitySuggestions,
  describeAiError,
  MAX_AI_CITIES,
  MAX_AI_DAYS,
  suggestCities,
} from './aiApi.ts'
import { PreferencesFields } from './PreferencesFields.tsx'

export interface SetupCity {
  slug: string
  name: string
  country: string
}

export interface GenerateRequest {
  cities: SetupCity[]
  startDate: string
  endDate: string
  name?: string
  preferences: AiPreferences
}

const ymd = (date: Date) => date.toISOString().slice(0, 10)
const addDays = (date: string, days: number) =>
  ymd(new Date(new Date(`${date}T00:00:00Z`).getTime() + days * 86_400_000))
const dayCount = (start: string, end: string) =>
  Math.round((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86_400_000) + 1

/**
 * Where and when: cities picked from the Triply catalog, or a country for which Triply AI
 * suggests catalog cities first; dates; travel style. Generating previews only.
 */
export function PlanSetup({
  initial,
  busy,
  onGenerate,
}: {
  initial: Partial<GenerateRequest>
  busy: boolean
  onGenerate: (request: GenerateRequest) => void
}) {
  const id = useId()
  const { withToken } = useAuth()
  const defaultStart = addDays(ymd(new Date()), 30)
  const [mode, setMode] = useState<'cities' | 'country'>('cities')
  const [cities, setCities] = useState<SetupCity[]>(initial.cities ?? [])
  const [startDate, setStartDate] = useState(initial.startDate ?? defaultStart)
  const [endDate, setEndDate] = useState(initial.endDate ?? addDays(defaultStart, 3))
  const [name, setName] = useState(initial.name ?? '')
  const [preferences, setPreferences] = useState<AiPreferences>(initial.preferences ?? {})

  // City search in the catalog.
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<Destination[]>([])
  const [searchError, setSearchError] = useState<string | null>(null)
  useEffect(() => {
    const text = query.trim()
    if (text.length < 2) {
      queueMicrotask(() => setResults([]))
      return
    }
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      fetchDestinations(
        { query: text, countryCode: ALL_COUNTRIES, page: 1 },
        controller.signal,
      ).then(
        (page) => {
          setResults(page.items.slice(0, 8))
          setSearchError(null)
        },
        () => {
          if (!controller.signal.aborted) setSearchError('The city search is unavailable.')
        },
      )
    }, 250)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [query])

  // Countries for the country-only flow.
  const [countries, setCountries] = useState<CountryOption[] | null>(null)
  const [countryCode, setCountryCode] = useState('')
  useEffect(() => {
    if (mode !== 'country' || countries !== null) return
    const controller = new AbortController()
    fetchCountryOptions(controller.signal).then(
      (options) => setCountries([...options].sort((a, b) => a.name.localeCompare(b.name))),
      () => {
        if (!controller.signal.aborted) setCountries([])
      },
    )
    return () => controller.abort()
  }, [mode, countries])

  const [suggesting, setSuggesting] = useState(false)
  const [suggestions, setSuggestions] = useState<CitySuggestions | null>(null)
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [suggestError, setSuggestError] = useState<string | null>(null)

  const days = dayCount(startDate, endDate)
  const datesValid = endDate >= startDate && days <= MAX_AI_DAYS
  const working = busy || suggesting

  function addCity(destination: Destination) {
    setCities((current) =>
      current.some((city) => city.slug === destination.id) || current.length >= MAX_AI_CITIES
        ? current
        : [
            ...current,
            { slug: destination.id, name: destination.name, country: destination.country },
          ],
    )
    setQuery('')
    setResults([])
  }

  async function suggest() {
    if (countryCode === '' || !datesValid) return
    setSuggesting(true)
    setSuggestError(null)
    try {
      const answer = await withToken((token) =>
        suggestCities(token, {
          countryCode,
          startDate,
          endDate,
          preferences: cleanPreferences(preferences),
        }),
      )
      setSuggestions(answer)
      setPicked(new Set(answer.suggestions.map((item) => item.city.slug)))
    } catch (caught) {
      setSuggestError(describeAiError(toApiError(caught)))
    } finally {
      setSuggesting(false)
    }
  }

  function adoptSuggestions() {
    if (suggestions === null) return
    setCities(
      suggestions.suggestions
        .filter((item) => picked.has(item.city.slug))
        .slice(0, MAX_AI_CITIES)
        .map((item) => ({
          slug: item.city.slug,
          name: item.city.name,
          country: item.city.countryName,
        })),
    )
    setMode('cities')
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (cities.length === 0 || !datesValid) return
    onGenerate({
      cities,
      startDate,
      endDate,
      name: name.trim() === '' ? undefined : name.trim(),
      preferences,
    })
  }

  return (
    <form className="ai-setup" onSubmit={submit} aria-label="Plan a trip with Triply AI">
      <section className="ai-card">
        <h3 className="ai-card-title">Where to</h3>
        <div className="ai-segment ai-segment-wide" role="tablist" aria-label="Choose by">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'cities'}
            onClick={() => setMode('cities')}
          >
            Cities
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'country'}
            onClick={() => setMode('country')}
          >
            A whole country
          </button>
        </div>

        {mode === 'cities' ? (
          <>
            {cities.length > 0 && (
              <ol className="ai-city-list" aria-label="Cities, in travel order">
                {cities.map((city, index) => (
                  <li key={city.slug} className="ai-city">
                    <span className="ai-city-index">{index + 1}</span>
                    <span className="min-w-0 flex-1 truncate">
                      {city.name}
                      <span className="ai-city-country"> · {city.country}</span>
                    </span>
                    <button
                      type="button"
                      className="ai-icon-btn"
                      disabled={working}
                      onClick={() =>
                        setCities((current) => current.filter((item) => item.slug !== city.slug))
                      }
                    >
                      <CloseIcon className="size-3.5" strokeWidth="2.6" />
                      <span className="sr-only">Remove {city.name}</span>
                    </button>
                  </li>
                ))}
              </ol>
            )}
            {cities.length < MAX_AI_CITIES ? (
              <div className="ai-search">
                <label htmlFor={`${id}-city`} className="sr-only">
                  Add a city
                </label>
                <SearchIcon className="ai-search-icon size-4" aria-hidden="true" />
                <input
                  id={`${id}-city`}
                  className="ai-input ai-input-search"
                  placeholder={cities.length === 0 ? 'Search a city…' : 'Add another city…'}
                  value={query}
                  autoComplete="off"
                  disabled={working}
                  onChange={(event) => setQuery(event.target.value)}
                />
                {results.length > 0 && (
                  <ul className="ai-results" aria-label="Matching cities">
                    {results.map((destination) => (
                      <li key={destination.id}>
                        <button type="button" onClick={() => addCity(destination)}>
                          <span className="ai-result-name">{destination.name}</span>
                          <span className="ai-result-country">{destination.country}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                {searchError !== null && <p className="ai-hint ai-hint-error">{searchError}</p>}
              </div>
            ) : (
              <p className="ai-hint">Up to {MAX_AI_CITIES} cities per plan.</p>
            )}
          </>
        ) : (
          <div className="ai-country">
            <label className="ai-field-row" htmlFor={`${id}-country`}>
              <span className="ai-label">Country</span>
              <select
                id={`${id}-country`}
                className="ai-input"
                value={countryCode}
                disabled={working || countries === null}
                onChange={(event) => {
                  setCountryCode(event.target.value)
                  setSuggestions(null)
                }}
              >
                <option value="">
                  {countries === null ? 'Loading countries…' : 'Choose a country'}
                </option>
                {countries?.map((country) => (
                  <option key={country.code} value={country.code}>
                    {country.name}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              className="ai-btn ai-btn-outline"
              disabled={working || countryCode === '' || !datesValid}
              onClick={() => void suggest()}
            >
              <SparklesIcon className="size-4" />
              {suggesting ? 'Choosing cities…' : 'Suggest cities'}
            </button>
            {suggestError !== null && (
              <p role="alert" className="ai-hint ai-hint-error">
                {suggestError}
              </p>
            )}
            {suggestions !== null && (
              <div className="ai-suggestions">
                <p className="ai-hint">
                  Triply AI suggests these {suggestions.country.name} cities for{' '}
                  {suggestions.totalDays} days. Untick any you want to skip.
                </p>
                <ul>
                  {suggestions.suggestions.map((item) => (
                    <li key={item.city.slug}>
                      <label className="ai-suggestion">
                        <input
                          type="checkbox"
                          checked={picked.has(item.city.slug)}
                          onChange={() =>
                            setPicked((current) => {
                              const next = new Set(current)
                              if (next.has(item.city.slug)) next.delete(item.city.slug)
                              else next.add(item.city.slug)
                              return next
                            })
                          }
                        />
                        <span>
                          <span className="ai-suggestion-name">
                            {item.city.name} · {item.days} {item.days === 1 ? 'day' : 'days'}
                          </span>
                          <span className="ai-suggestion-reason">{item.reason}</span>
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
                {suggestions.legs.length > 0 && (
                  <p className="ai-hint">
                    {suggestions.legs
                      .map(
                        (leg) => `${leg.from} → ${leg.to} ≈ ${leg.straightLineKm} km straight line`,
                      )
                      .join(' · ')}
                  </p>
                )}
                {suggestions.notes.map((note) => (
                  <p key={note} className="ai-hint">
                    {note}
                  </p>
                ))}
                <button
                  type="button"
                  className="ai-btn ai-btn-outline"
                  disabled={picked.size === 0}
                  onClick={adoptSuggestions}
                >
                  Use {picked.size} {picked.size === 1 ? 'city' : 'cities'}
                </button>
              </div>
            )}
          </div>
        )}
      </section>

      <section className="ai-card">
        <h3 className="ai-card-title">When</h3>
        <div className="ai-dates">
          <label className="ai-field-row">
            <span className="ai-label">Start</span>
            <input
              type="date"
              className="ai-input"
              required
              value={startDate}
              disabled={working}
              onChange={(event) => {
                const next = event.target.value
                const length = dayCount(startDate, endDate)
                setStartDate(next)
                if (next !== '' && length > 0) setEndDate(addDays(next, length - 1))
              }}
            />
          </label>
          <label className="ai-field-row">
            <span className="ai-label">End</span>
            <input
              type="date"
              className="ai-input"
              required
              min={startDate}
              value={endDate}
              disabled={working}
              onChange={(event) => setEndDate(event.target.value)}
            />
          </label>
        </div>
        <p className={datesValid ? 'ai-hint' : 'ai-hint ai-hint-error'}>
          {endDate < startDate
            ? 'The end date must be on or after the start.'
            : days > MAX_AI_DAYS
              ? `Triply AI plans trips of up to ${MAX_AI_DAYS} days.`
              : `${days} ${days === 1 ? 'day' : 'days'}`}
        </p>
        <label className="ai-field-row">
          <span className="ai-label">Trip name (optional)</span>
          <input
            className="ai-input"
            maxLength={120}
            value={name}
            disabled={working}
            placeholder="Triply AI names it if empty"
            onChange={(event) => setName(event.target.value)}
          />
        </label>
      </section>

      <section className="ai-card">
        <h3 className="ai-card-title">Travel style</h3>
        <PreferencesFields value={preferences} onChange={setPreferences} disabled={working} />
      </section>

      <button
        type="submit"
        className="ai-btn ai-btn-gold ai-btn-block"
        disabled={working || cities.length === 0 || !datesValid}
      >
        <SparklesIcon className="size-4" />
        {busy ? 'Planning your days…' : 'Generate itinerary'}
      </button>
      <p className="ai-hint">
        Places come from OpenStreetMap and the Triply catalog. Nothing is saved until you choose to
        save the draft.
      </p>
    </form>
  )
}
