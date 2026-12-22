import { type KeyboardEvent, useEffect, useId, useRef, useState } from 'react'
import { ArrowRightIcon, CloseIcon, PinSolidIcon } from '../../components/icons.tsx'
import { describeApiError } from '../../lib/api/errorMessages.ts'
import { PhotoCredit } from '../dashboard/DestinationPhoto.tsx'
import { useDestinationPhotos } from '../destinations/media.ts'
import type { Destination } from '../destinations/types.ts'
import { useTrips } from '../trips/tripsContext.ts'
import { CountryFlag } from './CountryFlag.tsx'
import { COUNTRY_CITY_LIMIT, languageLabels, useAllCountries, useCountryCities } from './api.ts'

type Tab = 'overview' | 'cities'

interface CountryPanelProps {
  code: string
  /** The name known from the globe, shown at once. */
  name: string
  onClose: () => void
  onOpenCity: (destination: Destination) => void
}

const numberFormat = new Intl.NumberFormat('en-US')

/** A country's card (same look as the destination panel): facts, its cities and trip planning. */
function CountryPanel({ code, name: pickedName, onClose, onOpenCity }: CountryPanelProps) {
  const ids = useId()
  const headingRef = useRef<HTMLHeadingElement>(null)
  const tabRefs = useRef<Record<Tab, HTMLButtonElement | null>>({ overview: null, cities: null })
  const [tabFor, setTabFor] = useState<{ code: string; tab: Tab }>({ code, tab: 'overview' })
  const tab = tabFor.code === code ? tabFor.tab : 'overview'
  const setTab = (next: Tab) => setTabFor({ code, tab: next })
  const trips = useTrips()

  const countries = useAllCountries()
  const info = countries.data?.find((item) => item.code === code) ?? null
  const cities = useCountryCities(code)
  const cityList = cities.data?.items ?? []
  const cover = cityList[0] ?? null
  const photo = useDestinationPhotos(cover?.id ?? null, cover?.name ?? '').data?.[0] ?? null
  const name = info?.name ?? pickedName
  const languages = info === null ? [] : languageLabels(info.languages)

  useEffect(() => {
    headingRef.current?.focus({ preventScroll: true })
  }, [code])

  function handleTabKey(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    event.preventDefault()
    const next: Tab = tab === 'overview' ? 'cities' : 'overview'
    setTab(next)
    tabRefs.current[next]?.focus()
  }

  const facts: { label: string; value: string }[] = []
  if (info !== null) {
    if (info.capital !== null) facts.push({ label: 'Capital', value: info.capital })
    if (info.currency !== null) {
      facts.push({
        label: 'Currency',
        value:
          info.currency.name === null
            ? info.currency.code
            : `${info.currency.name} (${info.currency.code})`,
      })
    }
    if (languages.length > 0) {
      facts.push({
        label: languages.length === 1 ? 'Language' : 'Languages',
        value: languages.join(', '),
      })
    }
    if (info.continent !== null) facts.push({ label: 'Region', value: info.continent })
  }

  const overview =
    countries.error !== null && info === null ? (
      <div role="alert" className="flex flex-col items-start gap-3 text-sm text-ink-muted">
        <p>{describeApiError(countries.error).description}</p>
        <button
          type="button"
          onClick={countries.retry}
          className="h-10 rounded-full bg-accent px-5 font-bold text-white hover:bg-accent-strong"
        >
          Try again
        </button>
      </div>
    ) : countries.data === null ? (
      <div aria-hidden="true" className="grid grid-cols-2 gap-2 motion-safe:animate-pulse">
        <div className="h-14 rounded-xl bg-sky-light" />
        <div className="h-14 rounded-xl bg-sky-light" />
      </div>
    ) : (
      <div className="flex flex-col gap-3">
        {facts.length === 0 ? (
          <p className="text-sm text-ink-muted">No country facts are available yet.</p>
        ) : (
          <dl className="grid grid-cols-2 gap-2">
            {facts.map((fact) => (
              <div key={fact.label} className="rounded-xl bg-sky-light/60 px-3 py-2">
                <dt className="text-[0.7rem] font-semibold tracking-wide text-ink-muted uppercase">
                  {fact.label}
                </dt>
                <dd className="text-sm font-bold break-words text-navy">{fact.value}</dd>
              </div>
            ))}
          </dl>
        )}
        {info !== null && info.destinationCount > 0 && (
          <button
            type="button"
            onClick={() => setTab('cities')}
            className="flex items-center gap-1.5 self-start rounded-full py-1 text-sm font-bold text-brand-text hover:underline"
          >
            {numberFormat.format(info.destinationCount)}{' '}
            {info.destinationCount === 1 ? 'destination' : 'destinations'} to explore
            <ArrowRightIcon className="size-4" />
          </button>
        )}
      </div>
    )

  const cityContent =
    cities.error !== null ? (
      <div role="alert" className="flex flex-col items-start gap-3 text-sm text-ink-muted">
        <p>{describeApiError(cities.error).description}</p>
        <button
          type="button"
          onClick={cities.retry}
          className="h-10 rounded-full bg-accent px-5 font-bold text-white hover:bg-accent-strong"
        >
          Try again
        </button>
      </div>
    ) : cities.data === null ? (
      <ul aria-hidden="true" className="flex flex-col gap-2 motion-safe:animate-pulse">
        {[0, 1, 2].map((item) => (
          <li key={item} className="h-12 rounded-xl bg-sky-light" />
        ))}
      </ul>
    ) : cityList.length === 0 ? (
      <p className="text-sm text-ink-muted">
        TRIPLY has no destinations in {name} yet. You can still plan a trip here.
      </p>
    ) : (
      <div className="flex flex-col gap-2">
        <ul className="flex flex-col gap-1">
          {cityList.map((city) => (
            <li key={city.id}>
              <button
                type="button"
                onClick={() => onOpenCity(city)}
                className="flex min-h-11 w-full items-center gap-2.5 rounded-xl px-2 py-2 text-left hover:bg-sky-light"
              >
                <PinSolidIcon className="size-4 shrink-0 text-brand" />
                <span className="min-w-0 flex-1 truncate text-sm font-bold text-navy">
                  {city.name}
                </span>
                <ArrowRightIcon className="size-4 shrink-0 text-ink-muted" />
                <span className="sr-only">: open details</span>
              </button>
            </li>
          ))}
        </ul>
        {cities.data.total > cityList.length && (
          <p className="text-xs text-ink-muted">
            Showing the {COUNTRY_CITY_LIMIT} largest of {numberFormat.format(cities.data.total)}.
          </p>
        )}
      </div>
    )

  return (
    <aside
      aria-labelledby={`${ids}-heading`}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !event.defaultPrevented) {
          event.preventDefault()
          onClose()
        }
      }}
      className="ui-dark ui-dark-glass enter-left flex max-h-full min-h-0 flex-col overflow-hidden rounded-[1.75rem] bg-surface text-navy shadow-[0_24px_60px_-18px_rgb(0_0_0/0.7)]"
    >
      <div
        onWheel={(event) => event.stopPropagation()}
        className="thin-scrollbar flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overscroll-contain scroll-smooth px-3 pb-4 sm:px-3.5"
      >
        <div
          className="relative mt-3 aspect-[2.4/1] shrink-0 overflow-hidden rounded-[1.25rem] sm:mt-3.5 sm:aspect-[16/9]"
          style={{ background: photo?.color ?? 'linear-gradient(135deg,#8fd0f5,#ffd2ad)' }}
        >
          {photo !== null ? (
            <img
              src={photo.url}
              alt={photo.altText === '' ? `${cover?.name ?? name}, ${name}` : photo.altText}
              className="absolute inset-0 size-full object-cover"
              style={photo.position === null ? undefined : { objectPosition: photo.position }}
            />
          ) : (
            <span className="absolute inset-0 flex items-center justify-center">
              <CountryFlag code={code} large />
            </span>
          )}
          <button
            type="button"
            onClick={onClose}
            className="absolute top-3 left-3 flex size-10 items-center justify-center rounded-full bg-surface/90 text-navy shadow-md hover:bg-surface"
          >
            <CloseIcon className="size-5" />
            <span className="sr-only">Close country details</span>
          </button>
        </div>
        {photo !== null && cover !== null && (
          <div className="-mt-2.5 flex flex-col gap-0.5 px-2 text-ink-muted">
            <p className="text-[0.7rem] leading-4">Photo: {cover.name}</p>
            <PhotoCredit photo={photo} />
          </div>
        )}

        <div className="flex flex-col gap-4 px-2">
          <h2
            id={`${ids}-heading`}
            ref={headingRef}
            tabIndex={-1}
            className="flex items-center gap-2 text-[1.65rem] leading-tight font-extrabold tracking-tight"
          >
            <CountryFlag code={code} />
            <span className="min-w-0 break-words">{name}</span>
          </h2>

          <div
            role="tablist"
            aria-label={`About ${name}`}
            className="sticky top-0 z-10 -mx-2 flex gap-1 border-b border-ink/10 bg-surface px-2 pt-2"
          >
            {(['overview', 'cities'] as const).map((item) => (
              <button
                key={item}
                ref={(element) => {
                  tabRefs.current[item] = element
                }}
                type="button"
                role="tab"
                id={`${ids}-${item}-tab`}
                aria-selected={tab === item}
                aria-controls={`${ids}-${item}-panel`}
                tabIndex={tab === item ? 0 : -1}
                onClick={() => setTab(item)}
                onKeyDown={handleTabKey}
                className={`relative -mb-px h-10 rounded-t-xl px-5 text-[0.95rem] font-semibold transition-colors ${
                  tab === item ? 'bg-sky-light text-[#1d5fa8]' : 'text-navy hover:bg-sky-light/60'
                }`}
              >
                {item === 'overview' ? 'Overview' : 'Cities'}
                {tab === item && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-0 bottom-0 h-[3px] rounded-full bg-[#1d5fa8]"
                  />
                )}
              </button>
            ))}
          </div>

          <div role="tabpanel" id={`${ids}-${tab}-panel`} aria-labelledby={`${ids}-${tab}-tab`}>
            {tab === 'overview' ? overview : cityContent}
          </div>
        </div>
      </div>

      <div className="shrink-0 border-t border-ink/10 bg-surface p-3 sm:px-5 sm:pb-4">
        <button
          type="button"
          onClick={() => trips.openPlanner({ kind: 'create', country: { code, name } })}
          className="flex h-12 w-full items-center justify-center gap-2.5 rounded-2xl bg-brand-hover text-lg font-bold text-white shadow-cta transition-colors hover:bg-brand-strong"
        >
          Plan a trip to {name}
          <ArrowRightIcon className="size-5" strokeWidth="2.6" />
        </button>
      </div>
    </aside>
  )
}

export default CountryPanel
