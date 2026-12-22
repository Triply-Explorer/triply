import { type KeyboardEvent, type ReactNode, useEffect, useId, useRef, useState } from 'react'
import {
  ArrowRightIcon,
  CloseIcon,
  CoffeeIcon,
  ForkKnifeIcon,
  GlobeIcon,
  HeartIcon,
  InfoIcon,
  LandmarkIcon,
  LocateIcon,
  MapIcon,
  MuseumIcon,
  StampIcon,
} from '../../../components/icons.tsx'
import type { ApiError } from '../../../lib/api/client.ts'
import { describeApiError } from '../../../lib/api/errorMessages.ts'
import type { ApiData } from '../../../lib/api/useApiData.ts'
import { PhotoCredit } from '../../dashboard/DestinationPhoto.tsx'
import { useFavorites } from '../../favorites/favoritesContext.ts'
import { usePassport } from '../../passport/passportContext.ts'
import { AddToTrip } from '../../trips/AddToTrip.tsx'
import { PlanTripForm } from '../../trips/PlanTripForm.tsx'
import GoogleMapsLinks from '../../streetmap/components/GoogleMapsLinks.tsx'
import { formatDistance, hasCoordinates, type LatLon, straightLineMeters } from '../distance.ts'
import {
  type Attribution,
  type PlaceCategory,
  type PlacesResult,
  useDestinationPhotos,
  useGuide,
} from '../media.ts'
import type { Destination, DestinationDetail } from '../types.ts'
import { CityNow } from './CityNow.tsx'
import { LocalFoods } from './LocalFoods.tsx'

export type PanelTab = 'overview' | 'places'

/** What the panel shows; kept by the page, so the map can follow it (and it survives map switches). */
export interface PlacesView {
  tab: PanelTab
  category: PlaceCategory | null
  placeId: string | null
}

export type MapView = 'satellite' | 'street'

interface DestinationPanelProps {
  destinationId: string
  /** The destination already known on screen, so the name appears at once. */
  summary: Destination | null
  detail: DestinationDetail | null
  error: ApiError | null
  onRetry: () => void
  onClose: () => void
  places: ApiData<PlacesResult>
  view: PlacesView
  onViewChange: (view: PlacesView) => void
  mapView: MapView
  onToggleMapView: () => void
}

type Tab = PanelTab

type UserLocation =
  { status: 'off' | 'locating' | 'denied' | 'unavailable' } | { status: 'on'; point: LatLon }

const CATEGORY_INFO: Record<PlaceCategory, { label: string; plural: string; icon: ReactNode }> = {
  attraction: { label: 'Sights', plural: 'Sights', icon: <LandmarkIcon className="size-4" /> },
  museum: { label: 'Museums', plural: 'Museums', icon: <MuseumIcon className="size-4" /> },
  restaurant: { label: 'Food', plural: 'Restaurants', icon: <ForkKnifeIcon className="size-4" /> },
  cafe: { label: 'Cafés', plural: 'Cafés', icon: <CoffeeIcon className="size-4" /> },
  // Only requested by name (the trip journey); Explore keeps its four categories.
  historic: {
    label: 'Historic',
    plural: 'Historic sites',
    icon: <LandmarkIcon className="size-4" />,
  },
  nature: { label: 'Nature', plural: 'Nature', icon: <LandmarkIcon className="size-4" /> },
}
const CATEGORY_ORDER: PlaceCategory[] = ['attraction', 'museum', 'restaurant', 'cafe']
const populationFormat = new Intl.NumberFormat('en-US', { notation: 'compact' })

/** Source credits (Wikipedia CC BY-SA, OpenStreetMap ODbL, Geoapify…), with their links. */
function Credits({ items }: { items: Attribution[] }) {
  if (items.length === 0) return null
  return (
    <p className="text-[0.7rem] leading-4 text-ink-muted">
      {items.map((item, index) => (
        <span key={`${item.provider}-${item.url}`}>
          {index > 0 && ' · '}
          <a
            href={item.url}
            target="_blank"
            rel="noopener noreferrer"
            className="underline underline-offset-2"
          >
            {item.text}
          </a>
          {item.license !== null && item.licenseUrl !== null && (
            <>
              {' '}
              (
              <a
                href={item.licenseUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="underline underline-offset-2"
              >
                {item.license}
              </a>
              )
            </>
          )}
        </span>
      ))}
    </p>
  )
}

/**
 * The selected destination (reference 4): photo, save, name, an Overview and a Places tab,
 * and "Plan a trip". Below: switch the map (street / satellite) and Google Maps directions to
 * the selected place or the city. Escape closes it.
 */
function DestinationPanel({
  destinationId,
  summary,
  detail,
  error,
  onRetry,
  onClose,
  places,
  view,
  onViewChange,
  mapView,
  onToggleMapView,
}: DestinationPanelProps) {
  const headingRef = useRef<HTMLHeadingElement>(null)
  const listRef = useRef<HTMLUListElement>(null)
  const tabRefs = useRef<Record<Tab, HTMLButtonElement | null>>({ overview: null, places: null })
  const [planOpen, setPlanOpen] = useState(false)
  // Read more / Show less of the description; closed again for another destination.
  const [expandedFor, setExpandedFor] = useState<string | null>(null)
  const expanded = expandedFor === destinationId
  const planRef = useRef<HTMLDivElement>(null)
  const [saveMessage, setSaveMessage] = useState<string | null>(null)
  const [distanceNoteOpen, setDistanceNoteOpen] = useState(false)
  // The user's position, only after they ask for it; kept in memory, never sent anywhere.
  const [userLocation, setUserLocation] = useState<UserLocation>({ status: 'off' })
  const ids = useId()
  const { tab, category, placeId } = view

  const place = detail ?? summary
  const name = place?.name ?? 'Destination'
  const country = place?.country ?? ''
  const photos = useDestinationPhotos(destinationId, place?.name ?? '')
  const guide = useGuide(destinationId)
  const favorites = useFavorites()
  const photo = photos.data?.[0] ?? null
  const placeList = places.data?.places ?? []
  const categories = CATEGORY_ORDER.filter((item) =>
    placeList.some((entry) => entry.category === item),
  )
  const selectedPlace = placeList.find((item) => item.id === placeId) ?? null
  const saved = favorites.isSaved(destinationId)
  const saving = favorites.pending.has(destinationId)
  const passport = usePassport()
  const countryCode = place?.countryCode ?? null
  const stamped = countryCode !== null && passport.isStamped(countryCode)
  const stamping = countryCode !== null && passport.pending.has(countryCode)
  // Distances: from the user (when shared) or from the destination's own coordinates, the
  // same point the backend searches places around (Geoapify proximity = city coordinates).
  const origin: LatLon | null =
    userLocation.status === 'on'
      ? userLocation.point
      : place !== null && hasCoordinates(place)
        ? place
        : null
  const originLabel = userLocation.status === 'on' ? 'from you' : 'from city center'

  // Focus moves to the panel whenever a destination opens (keyboard and screen readers).
  useEffect(() => {
    headingRef.current?.focus({ preventScroll: true })
  }, [destinationId])

  // A place picked on the map: its row scrolls into view inside the list.
  useEffect(() => {
    if (placeId === null) return
    const row = listRef.current?.querySelector<HTMLElement>(
      `[data-place-id="${CSS.escape(placeId)}"]`,
    )
    row?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [placeId, tab, category])

  function selectTab(next: Tab, nextCategory: PlaceCategory | null = null) {
    // A selected place stays selected while it is still in the list being shown.
    const keep =
      selectedPlace !== null && (nextCategory === null || selectedPlace.category === nextCategory)
    onViewChange({ tab: next, category: nextCategory, placeId: keep ? placeId : null })
  }

  function selectPlace(id: string) {
    onViewChange({ tab: 'places', category, placeId: id })
  }

  function locateUser() {
    if (userLocation.status === 'on') {
      setUserLocation({ status: 'off' })
      return
    }
    if (!('geolocation' in navigator)) {
      setUserLocation({ status: 'unavailable' })
      return
    }
    setUserLocation({ status: 'locating' })
    navigator.geolocation.getCurrentPosition(
      (position) =>
        setUserLocation({
          status: 'on',
          point: { latitude: position.coords.latitude, longitude: position.coords.longitude },
        }),
      (failure) =>
        setUserLocation({
          status: failure.code === failure.PERMISSION_DENIED ? 'denied' : 'unavailable',
        }),
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 300_000 },
    )
  }

  function handleTabKey(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    event.preventDefault()
    const next: Tab = tab === 'overview' ? 'places' : 'overview'
    onViewChange({ ...view, tab: next })
    tabRefs.current[next]?.focus()
  }

  async function handleStamp() {
    if (countryCode === null || country === '') return
    setSaveMessage(null)
    try {
      if (stamped) await passport.remove(countryCode)
      else await passport.stamp(countryCode, country)
    } catch {
      setSaveMessage('The passport could not be updated. Please try again.')
    }
  }

  async function handleSave() {
    if (place === null) return
    setSaveMessage(null)
    try {
      await favorites.toggle(place)
    } catch {
      setSaveMessage('Saving did not work. Please try again.')
    }
  }

  let overview: ReactNode
  if (error !== null) {
    const notFound = error.code === 'DESTINATION_NOT_FOUND'
    overview = (
      <div role="alert" className="flex flex-col items-start gap-3 text-sm text-ink-muted">
        <p>
          {notFound ? 'This destination could not be found.' : describeApiError(error).description}
        </p>
        {!notFound && (
          <button
            type="button"
            onClick={onRetry}
            className="h-10 rounded-full bg-accent px-5 font-bold text-white hover:bg-accent-strong"
          >
            Try again
          </button>
        )}
      </div>
    )
  } else {
    const text = guide.data?.text ?? detail?.description ?? summary?.description ?? null
    overview = (
      <div className="flex flex-col gap-4">
        {text === null ? (
          <div aria-hidden="true" className="flex flex-col gap-2 motion-safe:animate-pulse">
            <div className="h-3 rounded bg-ink/15" />
            <div className="h-3 rounded bg-ink/15" />
            <div className="h-3 w-3/4 rounded bg-ink/10" />
          </div>
        ) : (
          <div className="flex flex-col items-start gap-1">
            <p
              id={`${ids}-description`}
              className={`text-[0.95rem] leading-6 text-navy/85 ${expanded ? '' : 'line-clamp-4'}`}
            >
              {text}
            </p>
            {text.length > 220 && (
              <button
                type="button"
                aria-expanded={expanded}
                aria-controls={`${ids}-description`}
                onClick={() => setExpandedFor(expanded ? null : destinationId)}
                className="rounded-full py-1 text-sm font-bold text-brand-text hover:underline"
              >
                {expanded ? 'Show less' : 'Read more'}
              </button>
            )}
          </div>
        )}

        {categories.length > 0 && (
          <ul aria-label="Things to do" className="flex flex-wrap gap-2">
            {categories.map((item) => (
              <li key={item}>
                <button
                  type="button"
                  onClick={() => selectTab('places', item)}
                  className="flex h-9 items-center gap-1.5 rounded-full bg-sky-light px-3.5 text-sm font-semibold text-navy ring-1 ring-sky-deep/40 hover:bg-sky"
                >
                  <span className="text-[#1d5fa8]">{CATEGORY_INFO[item].icon}</span>
                  {CATEGORY_INFO[item].label}
                </button>
              </li>
            ))}
          </ul>
        )}

        {guide.data !== null && <Credits items={guide.data.attribution} />}

        <CityNow
          Credits={Credits}
          key={destinationId}
          destinationId={destinationId}
          cityName={name}
          countryCode={countryCode}
        />

        <LocalFoods
          destinationId={destinationId}
          cityName={name}
          country={country}
          countryCode={countryCode}
        />
      </div>
    )
  }

  let placesContent: ReactNode
  if (places.error !== null) {
    placesContent = (
      <div role="alert" className="flex flex-col items-start gap-3 text-sm text-ink-muted">
        <p>{describeApiError(places.error).description}</p>
        <button
          type="button"
          onClick={places.retry}
          className="h-10 rounded-full bg-accent px-5 font-bold text-white hover:bg-accent-strong"
        >
          Try again
        </button>
      </div>
    )
  } else if (places.data === null) {
    placesContent = (
      <ul aria-hidden="true" className="flex flex-col gap-2 motion-safe:animate-pulse">
        {[0, 1, 2, 3].map((index) => (
          <li key={index} className="h-12 rounded-xl bg-ink/10" />
        ))}
      </ul>
    )
  } else if (placeList.length === 0) {
    placesContent = (
      <p className="text-sm text-ink-muted">No places listed for this destination yet.</p>
    )
  } else {
    const shown =
      category === null ? placeList : placeList.filter((item) => item.category === category)
    let locationNote: string | null = null
    if (userLocation.status === 'denied')
      locationNote = 'Location access was denied. Distances are from the city center.'
    else if (userLocation.status === 'unavailable')
      locationNote = 'Your location is not available. Distances are from the city center.'
    placesContent = (
      <div className="flex flex-col gap-3">
        <div role="group" aria-label="Filter places" className="flex flex-wrap gap-1.5">
          {[null, ...categories].map((item) => (
            <button
              key={item ?? 'all'}
              type="button"
              aria-pressed={category === item}
              onClick={() => selectTab('places', item)}
              className={`h-8 rounded-full px-3 text-xs font-bold ${
                category === item ? 'bg-midnight text-white' : 'bg-sky-light text-navy hover:bg-sky'
              }`}
            >
              {item === null ? 'All' : CATEGORY_INFO[item].plural}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-muted">
          <button
            type="button"
            onClick={locateUser}
            disabled={userLocation.status === 'locating'}
            aria-pressed={userLocation.status === 'on'}
            className="flex h-8 items-center gap-1.5 rounded-full px-2.5 font-bold text-brand-text ring-1 ring-brand/30 hover:bg-brand-soft disabled:opacity-60"
          >
            <LocateIcon className="size-4" />
            {userLocation.status === 'locating'
              ? 'Locating…'
              : userLocation.status === 'on'
                ? 'Use city center'
                : 'Use my location'}
          </button>
          <span>Distances {originLabel}</span>
          <button
            type="button"
            aria-expanded={distanceNoteOpen}
            aria-controls={`${ids}-distance-note`}
            onClick={() => setDistanceNoteOpen((value) => !value)}
            className="flex size-7 items-center justify-center rounded-full text-ink-muted hover:bg-sky-light hover:text-navy"
          >
            <InfoIcon className="size-4" />
            <span className="sr-only">How distances are measured</span>
          </button>
          <p id={`${ids}-distance-note`} hidden={!distanceNoteOpen} className="w-full leading-5">
            Straight-line distance (as the crow flies), not walking or driving distance. Your
            location is only used on this page and is never saved or sent anywhere.
          </p>
          {locationNote !== null && (
            <p role="status" className="w-full leading-5 text-rose-900">
              {locationNote}
            </p>
          )}
        </div>

        <ul ref={listRef} aria-label="Places" className="flex flex-col gap-1">
          {shown.map((item) => {
            const selected = item.id === placeId
            const located = hasCoordinates(item)
            const meters =
              origin !== null && located ? straightLineMeters(origin, item) : item.distance
            return (
              <li key={item.id} data-place-id={item.id}>
                <button
                  type="button"
                  aria-pressed={selected}
                  disabled={!located}
                  onClick={() => selectPlace(item.id)}
                  className={`flex w-full items-center gap-3 rounded-2xl px-2 py-2 text-left transition-colors ${
                    selected ? 'bg-brand-soft ring-2 ring-brand/60' : 'hover:bg-sky-light/70'
                  } disabled:cursor-default`}
                >
                  <span
                    className={`flex size-9 shrink-0 items-center justify-center rounded-full ${
                      selected ? 'bg-brand text-white' : 'bg-sky-light text-[#1d5fa8]'
                    }`}
                  >
                    {CATEGORY_INFO[item.category].icon}
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate text-sm font-semibold text-navy">{item.name}</span>
                    <span className="truncate text-xs text-ink-muted">
                      {CATEGORY_INFO[item.category].label}
                      {item.address !== null ? ` · ${item.address}` : ''}
                    </span>
                  </span>
                  <span className="shrink-0 text-right text-xs leading-4 font-semibold text-ink-muted">
                    {formatDistance(meters)}
                    <span className="block font-normal">{originLabel}</span>
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
        <Credits items={places.data.attribution} />
      </div>
    )
  }

  return (
    <aside
      aria-labelledby="destination-details-heading"
      aria-busy={detail === null && error === null}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !event.defaultPrevented) {
          event.preventDefault()
          if (planOpen) setPlanOpen(false)
          else onClose()
        }
      }}
      className="ui-dark ui-dark-glass enter-left flex max-h-full min-h-0 flex-col overflow-hidden rounded-[1.75rem] bg-surface text-navy shadow-[0_24px_60px_-18px_rgb(0_0_0/0.7)]"
    >
      {/* One scroll area for the whole panel; the wheel never reaches the globe behind it. */}
      <div
        onWheel={(event) => event.stopPropagation()}
        className="thin-scrollbar flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overscroll-contain scroll-smooth px-3 pb-4 sm:px-3.5"
      >
        <div
          className="relative mt-3 aspect-[2.4/1] shrink-0 overflow-hidden rounded-[1.25rem] sm:mt-3.5 sm:aspect-[16/9]"
          style={{ background: photo?.color ?? 'linear-gradient(135deg,#8fd0f5,#ffd2ad)' }}
        >
          {photo !== null && (
            <img
              src={photo.url}
              alt={photo.altText === '' ? `${name}` : photo.altText}
              className="absolute inset-0 size-full object-cover"
              style={photo.position === null ? undefined : { objectPosition: photo.position }}
            />
          )}
          {photos.isLoading && (
            <div
              aria-hidden="true"
              className="absolute inset-0 bg-white/30 motion-safe:animate-pulse"
            />
          )}
          <button
            type="button"
            onClick={onClose}
            className="absolute top-3 left-3 flex size-10 items-center justify-center rounded-full bg-surface/90 text-navy shadow-md hover:bg-surface"
          >
            <CloseIcon className="size-5" />
            <span className="sr-only">Close details</span>
          </button>
          <button
            type="button"
            onClick={() => void handleSave()}
            disabled={saving || place === null}
            aria-pressed={saved}
            className="absolute top-3 right-3 flex size-11 items-center justify-center rounded-full bg-surface text-navy shadow-md transition-colors hover:text-brand"
          >
            <HeartIcon
              filled={saved}
              className={`size-5 ${saved ? 'text-brand' : ''}`}
              strokeWidth="2.2"
            />
            <span className="sr-only">{saved ? `Remove ${name} from saved` : `Save ${name}`}</span>
          </button>
        </div>
        {photo !== null && <PhotoCredit photo={photo} className="-mt-2.5 px-2 text-ink-muted" />}

        <div className="flex flex-col gap-4 px-2">
          <h2
            id="destination-details-heading"
            ref={headingRef}
            tabIndex={-1}
            className="text-[1.65rem] leading-tight font-extrabold tracking-tight"
          >
            {name}
            {country !== '' && <span>, {country}</span>}
          </h2>
          {countryCode !== null && country !== '' && (
            <button
              type="button"
              onClick={() => void handleStamp()}
              disabled={stamping}
              aria-pressed={stamped}
              className={`-mt-2 flex h-9 items-center gap-2 self-start rounded-full px-3.5 text-sm font-bold ring-1 transition-colors ${
                stamped
                  ? 'bg-gold-soft text-gold-text ring-[#ffc53d]'
                  : 'bg-surface text-navy ring-ink/15 hover:ring-[#ffb703]'
              }`}
            >
              <StampIcon className="size-4" strokeWidth="2.2" />
              {stamped ? `${country} is in your passport` : `Been to ${country}? Stamp my passport`}
            </button>
          )}
          {saveMessage !== null && (
            <p role="alert" className="-mt-2 text-sm text-rose-900">
              {saveMessage}
            </p>
          )}

          <div
            role="tablist"
            aria-label={`About ${name}`}
            className="sticky top-0 z-10 -mx-2 flex gap-1 border-b border-ink/10 bg-surface px-2 pt-2"
          >
            {(['overview', 'places'] as const).map((item) => (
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
                onClick={() => onViewChange({ ...view, tab: item })}
                onKeyDown={handleTabKey}
                className={`relative -mb-px h-10 rounded-t-xl px-5 text-[0.95rem] font-semibold transition-colors ${
                  tab === item ? 'bg-sky-light text-[#1d5fa8]' : 'text-navy hover:bg-sky-light/60'
                }`}
              >
                {item === 'overview' ? 'Overview' : 'Places'}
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
            {tab === 'overview' ? overview : placesContent}
          </div>

          {detail !== null && error === null && (
            <dl className="grid grid-cols-3 gap-2 text-center">
              {detail.population !== null && (
                <div className="rounded-xl bg-surface/70 px-2 py-2 ring-1 ring-ink/5">
                  <dt className="text-[0.7rem] font-semibold tracking-wide text-ink-muted uppercase">
                    People
                  </dt>
                  <dd className="text-sm font-bold text-navy">
                    {populationFormat.format(detail.population)}
                  </dd>
                </div>
              )}
              <div className="rounded-xl bg-surface/70 px-2 py-2 ring-1 ring-ink/5">
                <dt className="text-[0.7rem] font-semibold tracking-wide text-ink-muted uppercase">
                  Region
                </dt>
                <dd className="truncate text-sm font-bold text-navy">{detail.continent}</dd>
              </div>
              {detail.timezone !== null && (
                <div className="rounded-xl bg-surface/70 px-2 py-2 ring-1 ring-ink/5">
                  <dt className="text-[0.7rem] font-semibold tracking-wide text-ink-muted uppercase">
                    Time zone
                  </dt>
                  <dd className="truncate text-sm font-bold text-navy" title={detail.timezone}>
                    {detail.timezone.split('/').pop()?.replace(/_/g, ' ')}
                  </dd>
                </div>
              )}
            </dl>
          )}

          {planOpen && (
            <div
              ref={planRef}
              id={`${ids}-plan`}
              role="region"
              aria-label="Trip planning"
              className="enter-fade flex scroll-mb-4 flex-col gap-2 rounded-2xl bg-brand-soft p-4 text-sm"
            >
              <AddToTrip destination={{ id: destinationId, name }} />
              <PlanTripForm destinationId={destinationId} name={name} compact />
            </div>
          )}
        </div>
      </div>

      {/* Always reachable: plan a trip, street map and directions. */}
      <div className="flex shrink-0 flex-col gap-2 border-t border-ink/10 bg-surface p-3 sm:px-5 sm:pb-4">
        <button
          type="button"
          aria-expanded={planOpen}
          aria-controls={`${ids}-plan`}
          onClick={() => {
            const next = !planOpen
            setPlanOpen(next)
            if (next) {
              requestAnimationFrame(() =>
                planRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }),
              )
            }
          }}
          className="flex h-12 w-full items-center justify-center gap-2.5 rounded-2xl bg-brand-hover text-lg font-bold text-white shadow-cta transition-colors hover:bg-brand-strong"
        >
          Plan a trip
          <ArrowRightIcon className="size-5" strokeWidth="2.6" />
        </button>
        {place !== null && (
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              id="street-map-button"
              aria-pressed={mapView === 'street'}
              onClick={onToggleMapView}
              className="flex h-11 items-center justify-center gap-1.5 rounded-full border border-ink/15 bg-surface px-3 text-sm font-semibold whitespace-nowrap text-navy hover:border-accent hover:text-brand-text"
            >
              {mapView === 'street' ? (
                <GlobeIcon className="size-5" />
              ) : (
                <MapIcon className="size-5" />
              )}
              {mapView === 'street' ? 'Satellite view' : 'Street map'}
            </button>
            <GoogleMapsLinks place={selectedPlace ?? place} name={selectedPlace?.name ?? name} />
          </div>
        )}
      </div>
    </aside>
  )
}

export default DestinationPanel
