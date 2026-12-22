import { useEffect, useId, useRef } from 'react'
import { ArrowRightIcon, CloseIcon, DiceIcon, PinSolidIcon } from '../../components/icons.tsx'
import { describeApiError } from '../../lib/api/errorMessages.ts'
import { CountryFlag } from '../countries/CountryFlag.tsx'
import { languageLabels, useAllCountries, useCountryCities } from '../countries/api.ts'
import type { Destination } from '../destinations/types.ts'
import { describeSpinCountry, type SpinCountry, suggestedCities } from './spinTheWorld.ts'
import './spinTheWorld.css'

interface SpinResultCardProps {
  country: SpinCountry
  /**
   * false while the globe still spins: the card is mounted (hidden) so its facts and cities
   * load during the spin, and appears when the globe stops.
   */
  revealed: boolean
  /** "Plan This Trip" with the cities shown (possibly none, if they could not be loaded). */
  onPlan: (cities: Destination[]) => void
  onSpinAgain: () => void
  onClose: () => void
}

/** Where the globe stopped: the country, a short description, a few cities and what to do next. */
export function SpinResultCard({
  country,
  revealed,
  onPlan,
  onSpinAgain,
  onClose,
}: SpinResultCardProps) {
  const ids = useId()
  const headingRef = useRef<HTMLHeadingElement>(null)
  const countries = useAllCountries()
  const info = countries.data?.find((item) => item.code === country.code) ?? null
  const cities = useCountryCities(country.code)
  const suggestions = suggestedCities(cities.data?.items, country.code)
  const description = describeSpinCountry(
    country,
    info,
    info === null ? [] : languageLabels(info.languages),
  )

  // The card appears without a click on it: move focus there so it is announced and reachable.
  useEffect(() => {
    if (revealed) headingRef.current?.focus({ preventScroll: true })
  }, [country.code, revealed])
  const citiesLoading = cities.data === null && cities.error === null

  let cityContent
  if (cities.error !== null) {
    cityContent = (
      <div role="alert" className="spin-card-note flex flex-col items-start gap-2">
        <p>{describeApiError(cities.error).description}</p>
        <button type="button" onClick={cities.retry} className="spin-card-link">
          Try again
        </button>
      </div>
    )
  } else if (citiesLoading) {
    cityContent = (
      <ul aria-hidden="true" className="flex flex-wrap gap-2 motion-safe:animate-pulse">
        {[0, 1, 2].map((item) => (
          <li key={item} className="spin-card-chip spin-card-chip-placeholder" />
        ))}
      </ul>
    )
  } else if (suggestions.length === 0) {
    cityContent = (
      <p className="spin-card-note">
        TRIPLY has no cities in {country.name} yet. You can still plan a trip and add places.
      </p>
    )
  } else {
    cityContent = (
      <ul aria-label={`Suggested cities in ${country.name}`} className="flex flex-wrap gap-2">
        {suggestions.map((city) => (
          <li key={city.id} className="spin-card-chip">
            <PinSolidIcon className="size-3.5 shrink-0" />
            {city.name}
          </li>
        ))}
      </ul>
    )
  }

  return (
    <aside
      aria-labelledby={`${ids}-heading`}
      hidden={!revealed}
      data-spin-result={country.code}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !event.defaultPrevented) {
          event.preventDefault()
          onClose()
        }
      }}
      className="spin-card enter-left"
    >
      <div onWheel={(event) => event.stopPropagation()} className="spin-card-body thin-scrollbar">
        <div className="flex items-start justify-between gap-3">
          <p className="spin-card-eyebrow">The world chose</p>
          <button type="button" onClick={onClose} className="spin-card-close">
            <CloseIcon className="size-5" />
            <span className="sr-only">Close the result</span>
          </button>
        </div>

        <h2 id={`${ids}-heading`} ref={headingRef} tabIndex={-1} className="spin-card-title">
          <CountryFlag code={country.code} />
          <span className="min-w-0 break-words">{country.name}</span>
        </h2>

        {countries.data === null && countries.error === null ? (
          <div aria-hidden="true" className="flex flex-col gap-2 motion-safe:animate-pulse">
            <div className="spin-card-line w-full" />
            <div className="spin-card-line w-3/4" />
          </div>
        ) : (
          <p className="spin-card-text">{description}</p>
        )}

        <section aria-labelledby={`${ids}-cities`} className="flex flex-col gap-2.5">
          <h3 id={`${ids}-cities`} className="spin-card-subheading">
            Suggested cities
          </h3>
          {cityContent}
        </section>
      </div>

      <div className="spin-card-actions">
        <button
          type="button"
          onClick={() => onPlan(suggestions)}
          disabled={citiesLoading}
          className="spin-card-primary"
        >
          {citiesLoading ? 'Loading cities…' : 'Plan This Trip'}
          <ArrowRightIcon className="size-5" strokeWidth="2.6" />
        </button>
        <button type="button" onClick={onSpinAgain} className="spin-card-secondary">
          <DiceIcon className="size-5" strokeWidth="2.1" />
          Spin again
        </button>
      </div>
    </aside>
  )
}
