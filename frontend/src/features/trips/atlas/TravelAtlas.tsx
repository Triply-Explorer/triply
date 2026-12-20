import { useEffect, useMemo, useRef, useState } from 'react'
import { PhotoCredit } from '../../dashboard/DestinationPhoto.tsx'
import {
  type Place,
  foodScopeLabel,
  useCategoryPlaces,
  useDestinationPhotos,
  useFoods,
} from '../../destinations/media.ts'
import { useReducedMotion } from '../pages/midnightMotion.ts'
import { type Trip, type TripDestination, formatTripDates } from '../types.ts'
import { type AtlasCity, type AtlasCountryEntry, buildAtlasData } from './atlasData.ts'
import type { AtlasScene, AtlasView } from './atlasScene.ts'
import { CompassRose } from './CompassRose.tsx'

/** A city just added through "Add a City": the atlas flies to it and opens its note. */
export interface AtlasFocus {
  city: TripDestination
  /** Distinguishes two requests for the same city. */
  at: number
}

/** 38.42 → "38°25′ N" (the map centre, from the camera). */
function formatCoordinate(value: number, positive: string, negative: string): string {
  const absolute = Math.abs(value)
  const degrees = Math.floor(absolute)
  const minutes = Math.floor((absolute - degrees) * 60)
  return `${degrees}°${String(minutes).padStart(2, '0')}′ ${value >= 0 ? positive : negative}`
}

type SceneState = 'loading' | 'ready' | 'failed'

/**
 * The Travel Journal Atlas: a large 3D topographic map of the user's trips (real elevation,
 * borders, city coordinates and trip order), country tabs, and a city note with the trip
 * links and what the city is known for. The page below keeps working if WebGL is missing.
 */
export function TravelAtlas({
  trips,
  onOpenTrip,
  onAddCity,
  focus,
}: {
  trips: Trip[]
  onOpenTrip: (trip: Trip) => void
  /** Opens the "Add a City" dialog. */
  onAddCity: () => void
  focus: AtlasFocus | null
}) {
  const data = useMemo(() => buildAtlasData(trips), [trips])
  const reduced = useReducedMotion()
  const reducedRef = useRef(reduced)
  useEffect(() => {
    reducedRef.current = reduced
  }, [reduced])

  const hostRef = useRef<HTMLDivElement | null>(null)
  const layerRef = useRef<HTMLDivElement | null>(null)
  const sceneRef = useRef<AtlasScene | null>(null)
  const [state, setState] = useState<SceneState>('loading')
  const [terrain, setTerrain] = useState(true)
  const [chosenCountry, setChosenCountry] = useState<string | null>(null)
  const [selectedKey, setSelectedKey] = useState<string | null>(null)
  const [view, setView] = useState<AtlasView>({ heading: 0, latitude: null, longitude: null })

  // A city just added: select it (adjusting state while rendering, React's pattern for this).
  const [seenFocus, setSeenFocus] = useState<AtlasFocus | null>(null)
  if (focus !== seenFocus) {
    setSeenFocus(focus)
    if (focus !== null) {
      setSelectedKey(focus.city.cityId)
      setChosenCountry(focus.city.countryCode.toUpperCase())
    }
  }

  const country: AtlasCountryEntry | null =
    data.countries.find((entry) => entry.code === chosenCountry) ?? data.countries[0] ?? null
  const selected = data.cities.find((city) => city.key === selectedKey) ?? null

  // The Cesium scene: created on mount (lazily, its own chunk), destroyed on unmount.
  useEffect(() => {
    let cancelled = false
    let scene: AtlasScene | null = null
    void import('./atlasScene.ts')
      .then(({ AtlasScene: Scene }) => {
        if (cancelled || hostRef.current === null || layerRef.current === null) return
        scene = new Scene(
          hostRef.current,
          layerRef.current,
          {
            onTerrainLost: () => setTerrain(false),
            onGeography: () => undefined,
            onView: setView,
          },
          () => reducedRef.current,
        )
        sceneRef.current = scene
        setState('ready')
      })
      .catch(() => {
        if (!cancelled) setState('failed')
      })
    return () => {
      cancelled = true
      scene?.destroy()
      sceneRef.current = null
    }
  }, [])

  // Countries, routes and markers follow the trips.
  useEffect(() => {
    const scene = sceneRef.current
    if (state !== 'ready' || scene === null) return
    scene.setCountries(data.countries.map(({ code, visited }) => ({ code, visited })))
    scene.setRoutes(data.routes)
    scene.syncMarkers()
  }, [state, data])

  // The first view: the page's first country (once, when the map is ready).
  const firstFlight = useRef(false)
  useEffect(() => {
    const scene = sceneRef.current
    if (state !== 'ready' || scene === null || firstFlight.current || country === null) return
    firstFlight.current = true
    scene.focusCountry(country.code, country.cities)
  }, [state, country])

  // …and the camera flies to it once the map is there (after the first country flight).
  useEffect(() => {
    if (state !== 'ready' || focus === null) return
    sceneRef.current?.focusCity(focus.city)
  }, [state, focus])

  function chooseCountry(entry: AtlasCountryEntry) {
    setChosenCountry(entry.code)
    setSelectedKey(null)
    sceneRef.current?.focusCountry(entry.code, entry.cities)
  }

  function chooseCity(city: AtlasCity) {
    setSelectedKey(city.key)
    setChosenCountry(city.countryCode)
    sceneRef.current?.focusCity(city)
  }

  return (
    <section aria-labelledby="atlas-title" className="ja-atlas flex flex-col gap-5">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="flex flex-col gap-1.5">
          <p className="ja-eyebrow">The atlas</p>
          <h2 id="atlas-title" className="ja-serif text-[clamp(1.7rem,3vw,2.4rem)] leading-none">
            Where your journeys <em>took you</em>
          </h2>
          <p className="ja-muted text-sm">{atlasSummary(data.cities, data.countries)}</p>
        </div>
        <div className="flex min-w-0 flex-col gap-3 lg:items-end">
          <button type="button" onClick={onAddCity} className="ja-add-city self-start lg:self-end">
            <span aria-hidden="true">+</span> Add a City
          </button>
          {data.countries.length > 1 && (
            <div role="group" aria-label="Countries" className="ja-tabs no-scrollbar">
              {data.countries.map((entry) => (
                <button
                  key={entry.code}
                  type="button"
                  aria-pressed={entry.code === country?.code}
                  onClick={() => chooseCountry(entry)}
                  className="ja-tab"
                >
                  {entry.name}
                  <span className="ja-tab-count">{entry.cities.length}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="ja-map-frame">
        <div
          className="ja-map"
          data-state={state}
          data-routes={data.routes.map((route) => route.cities.join('>')).join(' ')}
        >
          <div ref={hostRef} className="ja-map-canvas" />
          <div ref={layerRef} className="ja-map-layer">
            {data.cities.map((city) => (
              <button
                key={city.key}
                type="button"
                data-atlas-lon={city.longitude}
                data-atlas-lat={city.latitude}
                data-atlas-city={city.key}
                data-visited={city.visited}
                aria-pressed={city.key === selectedKey}
                onClick={() => chooseCity(city)}
                className="ja-marker"
                style={{ display: 'none' }}
              >
                <span aria-hidden="true" className="ja-marker-dot" />
                <span className="ja-marker-label">
                  {city.name}
                  <span className="sr-only">
                    , {city.country}, {city.visited ? 'visited' : 'planned'}
                  </span>
                </span>
              </button>
            ))}
          </div>

          {state === 'loading' && (
            <p className="ja-map-status" role="status">
              Unfolding the map…
            </p>
          )}
          {state === 'failed' && (
            <div className="ja-map-fallback">
              <p className="ja-serif text-xl">The 3D map could not start on this device.</p>
              <p className="ja-muted text-sm">
                Your cities are still here, and your journal below.
              </p>
              <ul className="flex flex-wrap justify-center gap-2 pt-2">
                {data.cities.map((city) => (
                  <li key={city.key}>
                    <button type="button" className="ja-chip" onClick={() => chooseCity(city)}>
                      {city.name}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {state === 'ready' && (
            <div className="ja-map-controls" role="group" aria-label="Map controls">
              <button type="button" onClick={() => sceneRef.current?.zoom(0.6)}>
                <span aria-hidden="true">+</span>
                <span className="sr-only">Zoom in</span>
              </button>
              <button type="button" onClick={() => sceneRef.current?.zoom(1.6)}>
                <span aria-hidden="true">−</span>
                <span className="sr-only">Zoom out</span>
              </button>
              <button type="button" onClick={() => sceneRef.current?.rotate(-30)}>
                <span aria-hidden="true">⟲</span>
                <span className="sr-only">Rotate left</span>
              </button>
              <button type="button" onClick={() => sceneRef.current?.rotate(30)}>
                <span aria-hidden="true">⟳</span>
                <span className="sr-only">Rotate right</span>
              </button>
              {country !== null && (
                <button
                  type="button"
                  onClick={() => sceneRef.current?.focusCountry(country.code, country.cities)}
                >
                  <span aria-hidden="true">⌖</span>
                  <span className="sr-only">Show all of {country.name}</span>
                </button>
              )}
            </div>
          )}

          {state === 'ready' && (
            <>
              <button
                type="button"
                className="ja-compass"
                onClick={() => sceneRef.current?.resetNorth()}
                title="North up"
              >
                <CompassRose heading={view.heading} />
                <span className="sr-only">Turn the map north up</span>
              </button>
              {view.latitude !== null && view.longitude !== null && (
                <p className="ja-coordinates" aria-label="Map centre">
                  {formatCoordinate(view.latitude, 'N', 'S')} ·{' '}
                  {formatCoordinate(view.longitude, 'E', 'W')}
                </p>
              )}
            </>
          )}

          <ul className="ja-legend" aria-label="Map key">
            <li>
              <span aria-hidden="true" className="ja-key ja-key-visited" /> Visited
            </li>
            <li>
              <span aria-hidden="true" className="ja-key ja-key-planned" /> Planned
            </li>
            <li>
              <span aria-hidden="true" className="ja-key ja-key-route" /> Trip route
            </li>
            {!terrain && <li>Flat view (elevation unavailable)</li>}
          </ul>
        </div>

        {selected !== null && (
          <CityNote
            key={selected.key}
            city={selected}
            onClose={() => setSelectedKey(null)}
            onOpenTrip={onOpenTrip}
          />
        )}
      </div>
    </section>
  )
}

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`

/** "3 cities visited in 2 countries · 2 planned", from the trips only. */
function atlasSummary(cities: AtlasCity[], countries: AtlasCountryEntry[]): string {
  const visited = cities.filter((city) => city.visited).length
  const visitedCountries = countries.filter((entry) => entry.visited).length
  const planned = cities.length - visited
  const parts: string[] = []
  if (visited > 0) {
    parts.push(
      `${plural(visited, 'city', 'cities')} visited in ${plural(visitedCountries, 'country', 'countries')}`,
    )
  }
  if (planned > 0) {
    parts.push(
      visited > 0
        ? `${planned} planned`
        : `${plural(planned, 'city', 'cities')} planned in ${plural(countries.length, 'country', 'countries')}`,
    )
  }
  return parts.join(' · ')
}

const NOTABLE_LIMIT = 3

/** The note pinned beside the map for a city: its trips, dishes and places to see. */
function CityNote({
  city,
  onClose,
  onOpenTrip,
}: {
  city: AtlasCity
  onClose: () => void
  onOpenTrip: (trip: Trip) => void
}) {
  const photos = useDestinationPhotos(city.key, city.name)
  // Only a photo verified for this city (curated Wikimedia Commons), never a lookalike.
  const photo = photos.data?.find((item) => item.provider === 'wikimedia') ?? null
  const foods = useFoods(city.key)
  const museums = useCategoryPlaces(city.key, 'museum', NOTABLE_LIMIT)
  const history = useCategoryPlaces(city.key, 'historic', NOTABLE_LIMIT)
  const sights = useCategoryPlaces(city.key, 'attraction', NOTABLE_LIMIT)
  const nature = useCategoryPlaces(city.key, 'nature', NOTABLE_LIMIT)

  const places: Place[] = []
  const seen = new Set<string>()
  const lists = [history, museums, sights, nature].map((result) => result.data?.places ?? [])
  for (let round = 0; round < NOTABLE_LIMIT && places.length < 5; round++) {
    for (const list of lists) {
      const place = list[round]
      if (place === undefined || seen.has(place.name) || places.length >= 5) continue
      seen.add(place.name)
      places.push(place)
    }
  }
  const placesLoading = [museums, history, sights, nature].some(
    (result) => result.data === null && result.error === null,
  )
  const dishes = (foods.data ?? []).slice(0, 3)
  const place = { name: city.name, country: city.country, countryCode: city.countryCode }

  return (
    <aside className="ja-note" aria-label={`${city.name} notes`}>
      <div className="ja-note-head">
        <div>
          <p className="ja-eyebrow">
            {city.country} · {city.visited ? 'Visited' : 'Planned'}
          </p>
          <h3 className="ja-serif text-[1.9rem] leading-none">{city.name}</h3>
        </div>
        <button type="button" onClick={onClose} className="ja-icon-button">
          <span aria-hidden="true">×</span>
          <span className="sr-only">Close {city.name} notes</span>
        </button>
      </div>

      {photo !== null && (
        <figure className="ja-note-photo">
          <img src={photo.thumbnailUrl || photo.url} alt={photo.altText} loading="lazy" />
          <figcaption>
            <PhotoCredit photo={photo} />
          </figcaption>
        </figure>
      )}

      <div className="ja-note-section">
        <p className="ja-label">In your journal</p>
        <ul className="flex flex-col gap-2">
          {city.trips.map((trip) => (
            <li key={trip.id} className="ja-note-trip">
              <span className="min-w-0">
                <span className="ja-serif block truncate text-base">{trip.name}</span>
                <span className="ja-muted text-xs">{formatTripDates(trip)}</span>
              </span>
              <button type="button" className="ja-link" onClick={() => onOpenTrip(trip)}>
                Open journey<span className="sr-only">: {trip.name}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>

      <div className="ja-note-section">
        <p className="ja-label">Local flavours</p>
        {foods.data === null && foods.error === null ? (
          <p className="ja-skeleton" aria-hidden="true" />
        ) : dishes.length === 0 ? (
          <p className="ja-muted text-sm">No verified local dishes recorded for {city.name} yet.</p>
        ) : (
          <ul className="flex flex-col gap-1.5">
            {dishes.map((food) => (
              <li key={food.id} className="text-sm">
                <span className="font-semibold">{food.name}</span>{' '}
                <span className="ja-muted text-xs">· {foodScopeLabel(food, place)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="ja-note-section">
        <p className="ja-label">Worth seeing</p>
        {places.length === 0 && placesLoading ? (
          <p className="ja-skeleton" aria-hidden="true" />
        ) : places.length === 0 ? (
          <p className="ja-muted text-sm">No notable places found around {city.name}.</p>
        ) : (
          <ul className="flex flex-col gap-1.5">
            {places.map((item) => (
              <li key={item.id} className="text-sm">
                <span className="font-semibold">{item.name}</span>{' '}
                <span className="ja-muted text-xs">· {CATEGORY_LABEL[item.category]}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </aside>
  )
}

const CATEGORY_LABEL: Record<Place['category'], string> = {
  museum: 'Museum',
  historic: 'Historic',
  attraction: 'Sight',
  nature: 'Nature',
  restaurant: 'Restaurant',
  cafe: 'Café',
}
