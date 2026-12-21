import { useEffect, useEffectEvent, useState } from 'react'
import { useApiData } from '../../../lib/api/useApiData.ts'
import { fetchDestinationDetail } from '../../destinations/api.ts'
import {
  type DestinationPhoto,
  type PlaceCategory,
  fetchFoods,
  fetchPlaces,
  useDestinationPhotos,
  useForecast,
} from '../../destinations/media.ts'
import { formatDayMonth, parseDay } from '../tripInsights.ts'
import type { Trip, TripDestination } from '../types.ts'
import { type CardPhoto, foodPhoto, placePhoto } from './cardPhotos.ts'

/**
 * Data of the trip's "world" (the opening through the clouds, the city and its five doors).
 * Nothing here belongs to one city: the city is the trip's stop, its photos come from the
 * destination photo service, its time, weather and description from the destination API,
 * and each door opens on one of the city's own photos (labelled as such) until the first of
 * its listed places whose photo the card-photo service verifies replaces it.
 */

export type PortalCategory = Exclude<PlaceCategory, 'attraction'> | 'food'

export interface StockPhoto {
  src: string
  credit: string
  license: string
  licenseUrl: string
  sourceUrl: string
}

/** The cloud layers of the opening: two cloud decks seen from between them (no aircraft). */
export const CLOUDS_PHOTO: StockPhoto = {
  src: 'https://upload.wikimedia.org/wikipedia/commons/thumb/2/2a/Clouds_above_and_below_from_the_air.jpg/1920px-Clouds_above_and_below_from_the_air.jpg',
  credit: 'Capvideo',
  license: 'CC BY 4.0',
  licenseUrl: 'https://creativecommons.org/licenses/by/4.0',
  sourceUrl: 'https://commons.wikimedia.org/wiki/File:Clouds_above_and_below_from_the_air.jpg',
}

export interface Portal {
  category: PortalCategory
  title: string
  italic: string
}

export const PORTALS: Portal[] = [
  { category: 'museum', title: 'Museums', italic: 'rooms full of time' },
  { category: 'historic', title: 'Historic Places', italic: 'stones that remember' },
  { category: 'restaurant', title: 'Restaurants', italic: 'long tables' },
  { category: 'cafe', title: 'Cafés', italic: 'slow afternoons' },
  { category: 'food', title: 'Local Foods', italic: 'the taste of the place' },
]

/* ------------------------------------------------------------------ photos */

/** A destination photo at a larger rendition, for full-screen use (same file, same licence). */
export function largeVersion(photo: DestinationPhoto, width: number): string {
  if (photo.provider === 'unsplash' && /[?&]w=\d+/.test(photo.url)) {
    return photo.url.replace(/([?&])w=\d+/, `$1w=${width}`)
  }
  // Commons will not upscale: past the original's width it refuses, so stay at a width
  // most originals reach (the image falls back to the standard rendition if not).
  if (photo.provider === 'wikimedia' && /\/\d+px-/.test(photo.url)) {
    return photo.url.replace(/\/\d+px-/, `/${Math.min(width, 1920)}px-`)
  }
  return photo.url
}

/** "Photographer · licence" (Unsplash photos use the Unsplash License). */
export function photoLicence(photo: DestinationPhoto): string | null {
  return photo.license ?? (photo.provider === 'unsplash' ? 'Unsplash License' : null)
}

export interface CityScene {
  /** The photo the clouds open onto (the trip card's cover too), and the one behind the doors. */
  hero: DestinationPhoto | null
  backdrop: DestinationPhoto | null
  /** True once the photo service answered (with photos, none, or an error). */
  settled: boolean
}

/** The city's own photos: the first (the curated landmark or best-ranked) opens the world. */
export function useCityScene(city: TripDestination | null): CityScene {
  const photos = useDestinationPhotos(city?.cityId ?? null, city?.name ?? '')
  const list = photos.data ?? []
  return {
    hero: list[0] ?? null,
    backdrop: list[1] ?? list[0] ?? null,
    settled: city === null || photos.data !== null || photos.error !== null,
  }
}

/* --------------------------------------------------- time, weather, description */

function clock(timezone: string): string | null {
  try {
    return new Intl.DateTimeFormat('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
      timeZone: timezone,
    }).format(new Date())
  } catch {
    return null
  }
}

/** The city's local time, refreshed every half minute (null until the time zone is known). */
export function useLocalTime(timezone: string | null): string | null {
  const [, setTick] = useState(0)
  useEffect(() => {
    if (timezone === null) return
    const timer = window.setInterval(() => setTick((value) => value + 1), 30_000)
    return () => window.clearInterval(timer)
  }, [timezone])
  return timezone === null ? null : clock(timezone)
}

export interface CityConditions {
  timezone: string | null
  /** The destination's own one-paragraph description (catalog data). */
  description: string | null
  weather: {
    /** "Today" or the trip day the forecast reaches ("12 Apr"). */
    label: string
    max: number
    min: number
    description: string
  } | null
}

/**
 * What the world says about the city right now: its time zone and description
 * (GET /destinations/:slug) and the weather (GET /destinations/:slug/weather): the trip's
 * first day when the forecast reaches it, otherwise today's, labelled as such.
 */
export function useCityConditions(city: TripDestination | null, trip: Trip): CityConditions {
  const slug = city?.cityId ?? null
  const detail = useApiData(slug, (signal) => fetchDestinationDetail(slug ?? '', signal))
  const forecast = useForecast(slug)
  const days = forecast.data?.days ?? []
  const onTrip = days.find((day) => day.date >= trip.startDate && day.date <= trip.endDate)
  const day = onTrip ?? days[0]
  const description = detail.data?.description.trim() ?? ''
  return {
    timezone: forecast.data?.timezone ?? detail.data?.timezone ?? null,
    description: description === '' ? null : description,
    weather:
      day === undefined
        ? null
        : {
            label: onTrip === undefined ? 'Today' : formatDayMonth(parseDay(day.date)),
            max: Math.round(day.temperatureMax),
            min: Math.round(day.temperatureMin),
            description: day.description,
          },
  }
}

/* ------------------------------------------------------------------ a door */

export interface PortalView {
  /** "place": a verified photo of one listed place or dish; "city": the city's own photo. */
  kind: 'place' | 'city'
  src: string
  /** Larger rendition of the same file, when one can be asked for (else src again). */
  large: string
  caption: string
  credit: string
  license: string | null
  sourceUrl: string | null
  position: string | null
}

export interface PortalState {
  /** The city's own photo for this door: shown at once, and kept if nothing is verified. */
  base: PortalView | null
  /** A verified photo of one listed place or dish, once found (it fades in over `base`). */
  place: PortalView | null
  /** Still trying the listed items for a verified photo. */
  searching: boolean
  /** How many places or dishes the category lists (null while loading). */
  count: number | null
  /** The listing request failed. */
  failed: boolean
  /** Asks for the listing again (after a failure). */
  retry: () => void
}

/** Places tried per door before settling on the city photo (Wikimedia's budget). */
const MAX_TRIES = 5

interface Candidate {
  name: string
  load: () => Promise<CardPhoto | null>
}

/** Commons thumbnails can be asked for at another width; others are used as they are. */
function widerCommons(src: string, width: number): string {
  return src.includes('upload.wikimedia.org') && /\/\d+px-/.test(src)
    ? src.replace(/\/\d+px-/, `/${width}px-`)
    : src
}

/**
 * A door's listing, kept for a while in memory: the door and the scene it opens onto ask for
 * the same list, and a city revisited within the session should not ask again. A failed
 * request is forgotten at once, so "Try again" really asks again.
 */
const LISTING_MEMORY_MS = 1000 * 60 * 10
const listings = new Map<string, { at: number; request: Promise<unknown> }>()

function remembered<T>(key: string, load: () => Promise<T>): Promise<T> {
  const known = listings.get(key)
  if (known !== undefined && Date.now() - known.at < LISTING_MEMORY_MS) {
    return known.request as Promise<T>
  }
  const request = load()
  listings.set(key, { at: Date.now(), request })
  request.catch(() => {
    if (listings.get(key)?.request === request) listings.delete(key)
  })
  return request
}

/** Shared requests outlive the component that started them, so they are never aborted. */
const KEEP = new AbortController().signal

/** What one door opens onto: the city at once, then the first listed item with a verified photo. */
export function usePortalView(
  city: TripDestination,
  category: PortalCategory,
  index: number,
): PortalState {
  const isFood = category === 'food'
  const slug = city.cityId
  // Food is not a place category: its listing is the dishes, and the places request is not made.
  const placeCategory: PlaceCategory = category === 'food' ? 'museum' : category
  const places = useApiData(isFood ? null : `${slug}|${category}`, () =>
    remembered(`places|${slug}|${category}`, () => fetchPlaces(slug, KEEP, placeCategory, 12)),
  )
  const foods = useApiData(isFood ? slug : null, () =>
    remembered(`foods|${slug}`, () => fetchFoods(slug, KEEP)),
  )
  const cityPhotos = useDestinationPhotos(slug, city.name)

  const candidates: Candidate[] = isFood
    ? (foods.data ?? []).map((food) => ({ name: food.name, load: () => foodPhoto(food) }))
    : (places.data?.places ?? []).map((place) => ({
        name: place.name,
        load: () => placePhoto(place),
      }))
  const listed = isFood ? foods.data !== null : places.data !== null
  const failed = isFood ? foods.error !== null : places.error !== null
  const key = `${slug}|${category}|${candidates.map((item) => item.name).join('|')}`

  const [found, setFound] = useState<{ key: string; photo: CardPhoto | null; caption: string }>()

  // Tries the listed items in order; resolves to the first verified photo, or none.
  // Each item's answer is cached (cardPhotos.ts), so a second look costs no request.
  const search = useEffectEvent(async (isCancelled: () => boolean) => {
    for (const candidate of candidates.slice(0, MAX_TRIES)) {
      const photo = await candidate.load().catch(() => null)
      if (isCancelled()) return null
      if (photo !== null) return { key, photo, caption: candidate.name }
    }
    return { key, photo: null, caption: '' }
  })

  useEffect(() => {
    if (!listed || failed) return
    let cancelled = false
    void search(() => cancelled).then((result) => {
      if (!cancelled && result !== null) setFound(result)
    })
    return () => {
      cancelled = true
    }
  }, [key, listed, failed])

  const photos = cityPhotos.data ?? []
  const cityPhoto = photos.length === 0 ? null : photos[(index + 1) % photos.length]
  const base: PortalView | null =
    cityPhoto === null
      ? null
      : {
          kind: 'city',
          src: cityPhoto.url,
          large: largeVersion(cityPhoto, 1920),
          caption: city.name,
          credit: cityPhoto.photographer,
          license: photoLicence(cityPhoto),
          sourceUrl: cityPhoto.sourceUrl,
          position: cityPhoto.position,
        }

  const verified = found?.key === key ? found.photo : null
  const place: PortalView | null =
    verified === null || found === undefined
      ? null
      : {
          kind: 'place',
          src: verified.src,
          large: widerCommons(verified.src, 1920),
          caption: found.caption,
          credit: verified.credit,
          license: verified.license,
          sourceUrl: verified.sourceUrl,
          position: null,
        }

  return {
    base,
    place,
    searching: !failed && !(listed && (candidates.length === 0 || found?.key === key)),
    count: listed ? candidates.length : null,
    failed,
    retry: isFood ? foods.retry : places.retry,
  }
}

/* ------------------------------------------------------- the opening, once per trip */

const INTRO_KEY = 'triply.journey.intro.v1'
/** After this long the full opening plays again. */
const INTRO_MEMORY_MS = 1000 * 60 * 60 * 12

function readSeen(): Record<string, number> {
  try {
    const raw = window.localStorage.getItem(INTRO_KEY)
    const parsed: unknown = raw === null ? {} : JSON.parse(raw)
    return typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, number>) : {}
  } catch {
    return {}
  }
}

/** Whether this trip's full opening was seen recently (then a short version plays). */
export function introSeen(tripId: string): boolean {
  const at = readSeen()[tripId]
  return typeof at === 'number' && Date.now() - at < INTRO_MEMORY_MS
}

export function rememberIntro(tripId: string): void {
  try {
    const now = Date.now()
    // Keep the list short: only openings still remembered stay.
    const seen = Object.fromEntries(
      Object.entries(readSeen()).filter(([, at]) => now - at < INTRO_MEMORY_MS),
    )
    seen[tripId] = now
    window.localStorage.setItem(INTRO_KEY, JSON.stringify(seen))
  } catch {
    // Storage full or blocked: the full opening simply plays again next time.
  }
}

/**
 * Soft cloud vapour, generated by the browser once (fractal noise, tileable) and then only
 * moved: no download, and cheap to animate because it is a plain texture.
 */
export function vapourTexture(seed: number, density: number, frequency = '0.0028 0.0062') {
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='1400' height='800'><filter id='f' x='0' y='0' width='100%' height='100%'><feTurbulence type='fractalNoise' baseFrequency='${frequency}' numOctaves='5' seed='${seed}' stitchTiles='stitch'/><feColorMatrix values='0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 0 0 0 ${density} ${(-density / 2.2).toFixed(2)}'/></filter><rect width='100%' height='100%' filter='url(%23f)'/></svg>`
  return `url("data:image/svg+xml,${svg.replace(/</g, '%3C').replace(/>/g, '%3E').replace(/"/g, "'")}")`
}

/** Slow mist drifting over the city and the category skies. */
export const MIST = vapourTexture(11, 1.9)

/** The view-transition name a door shares with its category's sky. */
export const vtPortal = (portal: Portal) => `jw-portal-${portal.category}`

export function licenceLine(credit: string, license: string | null) {
  return license === null ? credit : `${credit} · ${license}`
}

/** "41.01° N · 28.98° E" */
export function formatCoordinates(latitude: number, longitude: number): string {
  const lat = `${Math.abs(latitude).toFixed(2)}° ${latitude >= 0 ? 'N' : 'S'}`
  const lon = `${Math.abs(longitude).toFixed(2)}° ${longitude >= 0 ? 'E' : 'W'}`
  return `${lat} · ${lon}`
}
