import { useEffect, useEffectEvent, useState } from 'react'
import { apiGet } from '../../lib/api/client.ts'
import { isRecord } from '../../lib/api/guards.ts'
import { useApiData } from '../../lib/api/useApiData.ts'
import {
  type DestinationPhoto,
  type PlaceCategory,
  useCategoryPlaces,
  useDestinationPhotos,
  useFoods,
} from '../../features/destinations/media.ts'
import { type CardPhoto, foodPhoto, placePhoto } from '../../features/trips/journey/cardPhotos.ts'
import type { TripDestination } from '../../features/trips/types.ts'

/**
 * Data of the "Beyond the map" prototype. Nothing here is specific to one city: the city
 * comes from the URL (later: the trip), its photos from the destination photo service, and
 * each portal shows the first of its own listed places whose photo the card-photo service
 * verifies; where none is verified, the city's own photo, labelled as such.
 */

export type PortalCategory = Exclude<PlaceCategory, 'attraction'> | 'food'

export interface StockPhoto {
  src: string
  credit: string
  license: string
  licenseUrl: string
  sourceUrl: string
}

/** The cloud layers of the intro: two cloud decks seen from between them (no aircraft). */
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

/* -------------------------------------------------------------------- the city */

/** GET /destinations/:slug, as the trip page knows a stop. */
async function fetchCity(slug: string, signal: AbortSignal): Promise<TripDestination> {
  const { data } = await apiGet(`/destinations/${encodeURIComponent(slug)}`, { signal })
  if (
    !isRecord(data) ||
    typeof data.id !== 'string' ||
    typeof data.name !== 'string' ||
    typeof data.country !== 'string' ||
    typeof data.latitude !== 'number' ||
    typeof data.longitude !== 'number'
  ) {
    throw new Error('The server sent the city in an unexpected format')
  }
  return {
    id: data.id,
    cityId: data.id,
    name: data.name,
    country: data.country,
    countryCode: typeof data.countryCode === 'string' ? data.countryCode : '',
    continent: typeof data.continent === 'string' ? data.continent : '',
    latitude: data.latitude,
    longitude: data.longitude,
    imageUrl: null,
    addedAt: '',
  }
}

export function useCity(slug: string) {
  return useApiData(slug, (signal) => fetchCity(slug, signal))
}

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

export interface CityScene {
  /** The photo the clouds open onto, and the one behind the portals (may be the same). */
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
    settled: photos.data !== null || photos.error !== null,
  }
}

/* ------------------------------------------------------------------ a portal */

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
  view: PortalView | null
  /** How many places or dishes the category lists (null while loading). */
  count: number | null
  /** The listing request failed. */
  failed: boolean
}

/** Places tried per portal before falling back to the city photo (Wikimedia's budget). */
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

/** What one portal opens onto: the first listed item with a verified photo, else the city. */
export function usePortalView(
  city: TripDestination,
  category: PortalCategory,
  index: number,
): PortalState {
  const isFood = category === 'food'
  const places = useCategoryPlaces(isFood ? null : city.cityId, isFood ? 'museum' : category, 12)
  const foods = useFoods(isFood ? city.cityId : null)
  const cityPhotos = useDestinationPhotos(city.cityId, city.name)

  const candidates: Candidate[] = isFood
    ? (foods.data ?? []).map((food) => ({ name: food.name, load: () => foodPhoto(food) }))
    : (places.data?.places ?? []).map((place) => ({
        name: place.name,
        load: () => placePhoto(place),
      }))
  const listed = isFood ? foods.data !== null : places.data !== null
  const failed = isFood ? foods.error !== null : places.error !== null
  const key = `${city.cityId}|${category}|${candidates.map((item) => item.name).join('|')}`

  const [found, setFound] = useState<{ key: string; photo: CardPhoto | null; caption: string }>()

  // Tries the listed items in order; resolves to the first verified photo, or none.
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

  const count = listed ? candidates.length : null
  if (found?.key === key && found.photo !== null) {
    const { photo } = found
    return {
      count,
      failed,
      view: {
        kind: 'place',
        src: photo.src,
        large: widerCommons(photo.src, 1920),
        caption: found.caption,
        credit: photo.credit,
        license: photo.license,
        sourceUrl: photo.sourceUrl,
        position: null,
      },
    }
  }

  // No verified photo (or none listed): the city itself, a different photo per portal.
  const settled = failed || (listed && (candidates.length === 0 || found?.key === key))
  const photos = cityPhotos.data ?? []
  if (!settled || photos.length === 0) return { count, failed, view: null }
  const photo = photos[(index + 1) % photos.length]
  return {
    count,
    failed,
    view: {
      kind: 'city',
      src: photo.url,
      large: largeVersion(photo, 1920),
      caption: city.name,
      credit: photo.photographer,
      license: photo.license ?? (photo.provider === 'unsplash' ? 'Unsplash License' : null),
      sourceUrl: photo.sourceUrl,
      position: photo.position,
    },
  }
}

/* ------------------------------------------------------- the intro, once per trip */

const INTRO_KEY = 'triply.world.intro.v1'
/** After this long the full intro plays again. */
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

/** Whether this trip's full intro was seen recently (then a short version plays). */
export function introSeen(tripKey: string): boolean {
  const at = readSeen()[tripKey]
  return typeof at === 'number' && Date.now() - at < INTRO_MEMORY_MS
}

export function rememberIntro(tripKey: string): void {
  try {
    const seen = readSeen()
    seen[tripKey] = Date.now()
    window.localStorage.setItem(INTRO_KEY, JSON.stringify(seen))
  } catch {
    // Storage full or blocked: the full intro simply plays again next time.
  }
}

export function forgetIntro(tripKey: string): void {
  try {
    const seen = readSeen()
    delete seen[tripKey]
    window.localStorage.setItem(INTRO_KEY, JSON.stringify(seen))
  } catch {
    // Nothing to forget.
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

/* ------------------------------------------------------------------- the page */

export function readParams() {
  const params = new URLSearchParams(window.location.search)
  return {
    city: params.get('city')?.trim() || 'istanbul',
    name: params.get('name')?.trim() || null,
    start: params.get('start'),
    end: params.get('end'),
  }
}

export function formatDates(start: string | null, end: string | null): string | null {
  const parse = (value: string | null) => {
    if (value === null || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null
    const date = new Date(`${value}T00:00:00`)
    return Number.isNaN(date.getTime()) ? null : date
  }
  const from = parse(start)
  const to = parse(end)
  if (from === null) return null
  const format = new Intl.DateTimeFormat('en', { day: 'numeric', month: 'long', year: 'numeric' })
  return to === null || to < from ? format.format(from) : format.formatRange(from, to)
}

/** "41.01° N · 28.98° E" */
export function formatCoordinates(latitude: number, longitude: number): string {
  const lat = `${Math.abs(latitude).toFixed(2)}° ${latitude >= 0 ? 'N' : 'S'}`
  const lon = `${Math.abs(longitude).toFixed(2)}° ${longitude >= 0 ? 'E' : 'W'}`
  return `${lat} · ${lon}`
}
