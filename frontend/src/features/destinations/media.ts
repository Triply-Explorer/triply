import { useEffect, useState } from 'react'
import { ApiError, apiGet } from '../../lib/api/client.ts'
import { isRecord } from '../../lib/api/guards.ts'
import { useApiData } from '../../lib/api/useApiData.ts'
import { curatedPhoto } from './curatedPhotos.ts'

/**
 * Photos, places and the travel guide of a destination, from the TRIPLY backend (which calls
 * Unsplash, Geoapify/OpenStreetMap and Wikipedia; no key is ever in the frontend). Each
 * source must be credited where its content is shown: see the `attribution` fields.
 */

export interface Attribution {
  provider: string
  text: string
  url: string
  license: string | null
  licenseUrl: string | null
}

export interface DestinationPhoto {
  id: string
  /** Unsplash (via the backend) or a curated Wikimedia Commons landmark photo. */
  provider: 'unsplash' | 'wikimedia'
  url: string
  thumbnailUrl: string
  altText: string
  /** Average colour, shown while the photo loads. */
  color: string | null
  photographer: string
  photographerUrl: string
  /** The photo's own page (Unsplash or Commons). */
  sourceUrl: string | null
  /** Commons photos carry their licence; Unsplash photos use the Unsplash License. */
  license: string | null
  licenseUrl: string | null
  /** CSS object-position for a wide crop, when the subject is not centred. */
  position: string | null
}

export type PlaceCategory = 'attraction' | 'museum' | 'restaurant' | 'cafe' | 'historic' | 'nature'

export interface Place {
  id: string
  name: string
  category: PlaceCategory
  address: string | null
  description: string | null
  latitude: number
  longitude: number
  /** Metres from the city centre. */
  distance: number
}

/**
 * With `expand=area`: "pending" while the backend also searches the destination's whole city
 * or province (ask again shortly), "complete" once that is merged in, "unavailable" when it
 * cannot be done. null: not asked for.
 */
export type PlacesAreaStatus = 'pending' | 'complete' | 'unavailable'

export interface PlacesResult {
  places: Place[]
  attribution: Attribution[]
  area: PlacesAreaStatus | null
  /** The searched area's name ("Aydın") once merged in, otherwise null. */
  areaName: string | null
}

export interface Guide {
  text: string
  source: 'wikipedia' | 'curated' | 'generated'
  sourceUrl: string | null
  title: string | null
  attribution: Attribution[]
}

const PLACE_CATEGORIES: readonly string[] = [
  'attraction',
  'museum',
  'restaurant',
  'cafe',
  'historic',
]
/** Unsplash's free tier allows ≈50 requests an hour: photos are kept for this browser session. */
const PHOTO_CACHE_PREFIX = 'triply.photos.'
const MAX_CACHED_PHOTOS = 6
const photoMemory = new Map<string, Promise<DestinationPhoto[]>>()

function invalid(what: string): ApiError {
  return new ApiError('invalid-response', `The server sent ${what} in an unexpected format`)
}

function toAttributions(value: unknown): Attribution[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((item) => {
    if (!isRecord(item) || typeof item.text !== 'string' || typeof item.url !== 'string') return []
    return [
      {
        provider: typeof item.provider === 'string' ? item.provider : '',
        text: item.text,
        url: item.url,
        license: typeof item.license === 'string' ? item.license : null,
        licenseUrl: typeof item.licenseUrl === 'string' ? item.licenseUrl : null,
      },
    ]
  })
}

function toPhoto(value: unknown): DestinationPhoto | null {
  if (!isRecord(value)) return null
  const { id, url, thumbnailUrl, altText, color, photographer, sourceUrl } = value
  if (
    typeof id !== 'string' ||
    typeof url !== 'string' ||
    !url.startsWith('https://') ||
    !isRecord(photographer) ||
    typeof photographer.name !== 'string' ||
    typeof photographer.profileUrl !== 'string'
  ) {
    return null
  }
  return {
    id,
    provider: 'unsplash',
    url,
    thumbnailUrl: typeof thumbnailUrl === 'string' ? thumbnailUrl : url,
    altText: typeof altText === 'string' ? altText : '',
    color: typeof color === 'string' ? color : null,
    photographer: photographer.name,
    photographerUrl: photographer.profileUrl,
    sourceUrl: typeof sourceUrl === 'string' ? sourceUrl : null,
    license: null,
    licenseUrl: null,
    position: null,
  }
}

function readCachedPhotos(slug: string): DestinationPhoto[] | null {
  try {
    const text = window.sessionStorage.getItem(PHOTO_CACHE_PREFIX + slug)
    if (text === null) return null
    const parsed = JSON.parse(text) as unknown
    if (!Array.isArray(parsed)) return null
    return parsed.map(toPhoto).filter((photo) => photo !== null)
  } catch {
    return null
  }
}

function writeCachedPhotos(slug: string, photos: DestinationPhoto[]): void {
  try {
    const stored = photos.slice(0, MAX_CACHED_PHOTOS).map((photo) => ({
      ...photo,
      photographer: { name: photo.photographer, profileUrl: photo.photographerUrl },
    }))
    window.sessionStorage.setItem(PHOTO_CACHE_PREFIX + slug, JSON.stringify(stored))
  } catch {
    // Storage full or blocked: the photos are simply requested again next time.
  }
}

/** GET /destinations/:slug/images: Unsplash photos (an empty list when none are available). */
function fetchUnsplashPhotos(slug: string): Promise<DestinationPhoto[]> {
  const known = photoMemory.get(slug)
  if (known !== undefined) return known
  const cached = readCachedPhotos(slug)
  if (cached !== null) {
    const result = Promise.resolve(cached)
    photoMemory.set(slug, result)
    return result
  }
  // Not tied to one component's AbortSignal: several cards may wait for the same photos.
  const request = apiGet(`/destinations/${encodeURIComponent(slug)}/images`).then(
    ({ data, meta }) => {
      if (!Array.isArray(data)) throw invalid('photos')
      const photos = data.map(toPhoto).filter((photo) => photo !== null)
      const status = isRecord(meta) ? meta.unsplash : undefined
      // "unavailable" is temporary: try again on the next visit, not from the cache.
      if (status !== 'unavailable') writeCachedPhotos(slug, photos)
      return photos
    },
  )
  request.catch(() => photoMemory.delete(slug))
  photoMemory.set(slug, request)
  return request
}

/** Words that tie a photo description to the city: its name, plus known landmarks. */
const LANDMARK_WORDS: Record<string, string[]> = {
  antalya: ['kaleiçi', 'kaleici', 'hadrian', 'konyaaltı', 'konyaalti', 'yivli'],
  istanbul: ['bosphorus', 'galata', 'hagia', 'sophia', 'blue mosque', 'golden horn'],
  izmir: ['clock tower', 'kordon', 'konak'],
  kayseri: ['erciyes', 'castle'],
  budapest: ['parliament', 'chain bridge', 'danube', 'buda'],
  paris: ['eiffel', 'seine', 'louvre'],
  rome: ['colosseum', 'colosseo', 'vatican', 'trevi'],
}

/**
 * Unsplash photos that name the city or one of its landmarks first (stable otherwise). Most
 * descriptions name neither ("a white lighthouse"), so this only helps; the backend query
 * is what really decides (see docs/destination-photo-requirements.md).
 */
function rankPhotos(slug: string, name: string, photos: DestinationPhoto[]): DestinationPhoto[] {
  const words = [name.toLowerCase(), ...(LANDMARK_WORDS[slug] ?? [])]
  const score = (photo: DestinationPhoto) => {
    const text = photo.altText.toLowerCase()
    return words.some((word) => word !== '' && text.includes(word)) ? 1 : 0
  }
  return photos
    .map((photo, index) => ({ photo, index, score: score(photo) }))
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map((item) => item.photo)
}

/**
 * The photos of a destination: a curated landmark photo first (major destinations), then
 * the Unsplash photos, those that name the city or a landmark first. With a curated photo,
 * an Unsplash failure does not matter.
 */
export function fetchDestinationPhotos(slug: string, name = ''): Promise<DestinationPhoto[]> {
  const curated = curatedPhoto(slug)
  const unsplash = fetchUnsplashPhotos(slug).then((photos) => rankPhotos(slug, name, photos))
  if (curated === null) return unsplash
  return unsplash.then(
    (photos) => [curated, ...photos],
    () => [curated],
  )
}

/**
 * GET /destinations/:slug/places: attractions, museums, restaurants and cafés nearby (one
 * shared list of 20), or one category only. One category per request keeps dense cities from
 * crowding museums out of a shared nearest-first list.
 */
export async function fetchPlaces(
  slug: string,
  signal: AbortSignal,
  category?: PlaceCategory,
  limit = 20,
  expand = false,
): Promise<PlacesResult> {
  const params: Record<string, string | number> =
    category === undefined ? { limit } : { category, limit }
  if (expand) params.expand = 'area'
  const { data, meta } = await apiGet(`/destinations/${encodeURIComponent(slug)}/places`, {
    signal,
    params,
  })
  if (!Array.isArray(data)) throw invalid('places')
  const places = data.flatMap((item): Place[] => {
    if (!isRecord(item)) return []
    const { id, name, category, address, description, latitude, longitude, distance } = item
    if (
      typeof id !== 'string' ||
      typeof name !== 'string' ||
      typeof category !== 'string' ||
      !PLACE_CATEGORIES.includes(category) ||
      typeof latitude !== 'number' ||
      typeof longitude !== 'number'
    ) {
      return []
    }
    return [
      {
        id,
        name,
        category: category as PlaceCategory,
        address: typeof address === 'string' ? address : null,
        description: typeof description === 'string' ? description : null,
        latitude,
        longitude,
        distance: typeof distance === 'number' ? distance : 0,
      },
    ]
  })
  const area =
    isRecord(meta) &&
    (meta.area === 'pending' || meta.area === 'complete' || meta.area === 'unavailable')
      ? meta.area
      : null
  return {
    places,
    attribution: isRecord(meta) ? toAttributions(meta.attribution) : [],
    area,
    areaName: isRecord(meta) && typeof meta.areaName === 'string' ? meta.areaName : null,
  }
}

/** GET /destinations/:slug/guide: an introduction (Wikipedia when a verified article exists). */
export async function fetchGuide(slug: string, signal: AbortSignal): Promise<Guide> {
  const { data, meta } = await apiGet(`/destinations/${encodeURIComponent(slug)}/guide`, {
    signal,
  })
  const overview = isRecord(data) ? data.overview : undefined
  if (!isRecord(overview) || typeof overview.text !== 'string') throw invalid('the guide')
  const source = overview.source
  return {
    text: overview.text,
    source: source === 'wikipedia' || source === 'curated' ? source : 'generated',
    sourceUrl: typeof overview.sourceUrl === 'string' ? overview.sourceUrl : null,
    title: typeof overview.title === 'string' ? overview.title : null,
    attribution: isRecord(meta) ? toAttributions(meta.attribution) : [],
  }
}

export function useDestinationPhotos(slug: string | null, name = '') {
  return useApiData(slug, () => fetchDestinationPhotos(slug ?? '', name))
}

export function usePlaces(slug: string | null) {
  return useApiData(slug, (signal) => fetchPlaces(slug ?? '', signal))
}

/** One category of places (its own request and limit). */
/** Sights worth looking for across the whole city or province, not only near its centre. */
const AREA_CATEGORIES: readonly PlaceCategory[] = ['museum', 'historic', 'attraction', 'nature']
/** While the area search runs: ask again after these pauses (about half a minute in all). */
export const AREA_POLL_DELAYS_MS = [2_500, 4_000, 6_000, 8_000, 10_000]

/**
 * One category of places. Museums, historic places and attractions also ask for the whole
 * area: the nearby list shows at once, and while the answer is "pending" it is asked again a
 * few times; each newer answer replaces the list. A failed follow-up keeps what is shown.
 */
export function useCategoryPlaces(slug: string | null, category: PlaceCategory, limit = 12) {
  const expand = AREA_CATEGORIES.includes(category)
  const key = slug === null ? null : `${slug}|${category}|${limit}`
  const first = useApiData(key, (signal) =>
    fetchPlaces(slug ?? '', signal, category, limit, expand),
  )
  const [later, setLater] = useState<{ key: string; data: PlacesResult } | null>(null)
  const pending = first.data?.area === 'pending'

  useEffect(() => {
    if (!pending || key === null || slug === null) return
    const controller = new AbortController()
    let timer = 0
    let step = 0
    const poll = () => {
      timer = window.setTimeout(() => {
        fetchPlaces(slug, controller.signal, category, limit, true).then(
          (result) => {
            setLater({ key, data: result })
            step += 1
            if (result.area === 'pending' && step < AREA_POLL_DELAYS_MS.length) poll()
          },
          () => {
            // The nearby list stays; the next visit asks again.
          },
        )
      }, AREA_POLL_DELAYS_MS[step])
    }
    poll()
    return () => {
      controller.abort()
      window.clearTimeout(timer)
    }
  }, [pending, key, slug, category, limit])

  const newer = later !== null && later.key === key ? later.data : null
  return { ...first, data: first.data === null ? null : (newer ?? first.data) }
}

export type WeatherCondition =
  | 'clear'
  | 'partly_cloudy'
  | 'cloudy'
  | 'fog'
  | 'drizzle'
  | 'rain'
  | 'snow'
  | 'thunderstorm'
  | 'unknown'

export interface WeatherNow {
  temperature: number
  apparentTemperature: number
  condition: WeatherCondition
  description: string
  isDay: boolean
}

const CONDITIONS: readonly string[] = [
  'clear',
  'partly_cloudy',
  'cloudy',
  'fog',
  'drizzle',
  'rain',
  'snow',
  'thunderstorm',
]

const condition = (value: unknown): WeatherCondition =>
  typeof value === 'string' && CONDITIONS.includes(value) ? (value as WeatherCondition) : 'unknown'

/** One day of the Open-Meteo forecast (GET /destinations/:slug/weather). */
export interface ForecastDay {
  condition: WeatherCondition
  date: string
  description: string
  temperatureMin: number
  temperatureMax: number
  precipitationProbability: number | null
}

export interface Forecast {
  current: WeatherNow | null
  attribution: Attribution[]
  timezone: string
  days: ForecastDay[]
}

export async function fetchForecast(slug: string, signal: AbortSignal): Promise<Forecast> {
  const { data, meta } = await apiGet(`/destinations/${encodeURIComponent(slug)}/weather`, {
    signal,
  })
  if (!isRecord(data) || typeof data.timezone !== 'string' || !Array.isArray(data.daily)) {
    throw invalid('the weather')
  }
  const days = data.daily.flatMap((item): ForecastDay[] => {
    if (
      !isRecord(item) ||
      typeof item.date !== 'string' ||
      !Number.isFinite(Date.parse(item.date + 'T00:00:00Z')) ||
      typeof item.description !== 'string' ||
      typeof item.temperatureMin !== 'number' ||
      typeof item.temperatureMax !== 'number'
    ) {
      return []
    }
    return [
      {
        date: item.date,
        condition: condition(item.condition),
        description: item.description,
        temperatureMin: item.temperatureMin,
        temperatureMax: item.temperatureMax,
        precipitationProbability:
          typeof item.precipitationProbability === 'number' ? item.precipitationProbability : null,
      },
    ]
  })
  const c = data.current
  const current =
    isRecord(c) &&
    typeof c.temperature === 'number' &&
    typeof c.apparentTemperature === 'number' &&
    typeof c.description === 'string'
      ? {
          temperature: c.temperature,
          apparentTemperature: c.apparentTemperature,
          description: c.description,
          condition: condition(c.condition),
          isDay: c.isDay !== false,
        }
      : null
  return {
    timezone: data.timezone,
    days,
    current,
    attribution: isRecord(meta) ? toAttributions(meta.attribution) : [],
  }
}

export function useForecast(slug: string | null) {
  return useApiData(slug, (signal) => fetchForecast(slug ?? '', signal))
}

export function useGuide(slug: string | null) {
  return useApiData(slug, (signal) => fetchGuide(slug ?? '', signal))
}

/**
 * "city": a speciality of this destination; "region": a dish of its region (in Türkiye its
 * province); "country": a dish of its whole country.
 */
export type FoodScope = 'city' | 'region' | 'country'

/** A curated traditional dish (GET /destinations/:slug/foods). */
export interface LocalFood {
  id: string
  name: string
  description: string
  scope: FoodScope
  /** The region's name ("Aydın") when scope is "region", otherwise null. */
  region: string | null
  /** A registry record or an article about the dish (older dishes: a Wikipedia lookup). */
  sourceUrl: string | null
  /** A Wikimedia Commons file chosen for the dish, or null (the card then looks one up). */
  imageUrl: string | null
  imageAttribution: string | null
  /**
   * 1 = this destination's most famous dish or product (curated per city), null when not
   * featured. Older backends do not send it.
   */
  featuredRank?: number | null
}

/**
 * Where a dish belongs, as the card says it: "Aydın specialty", "From Aydın Province" (a
 * Turkish province; other regions keep their own name), "Across Türkiye".
 */
export function foodScopeLabel(
  food: Pick<LocalFood, 'scope' | 'region'>,
  place: { name: string; country: string; countryCode: string | null },
): string {
  if (food.scope === 'city') return `${place.name} specialty`
  if (food.scope === 'region') {
    if (food.region === null) return 'From this region'
    return place.countryCode === 'TR' ? `From ${food.region} Province` : `From ${food.region}`
  }
  return place.country === '' ? 'Across the country' : `Across ${place.country}`
}

/** Where a source link leads, for the "Read more" text. */
export function foodSourceName(sourceUrl: string): string {
  try {
    const host = new URL(sourceUrl).hostname
    if (host === 'ci.turkpatent.gov.tr') return 'the geographical indication registry'
    if (host.endsWith('.wikipedia.org')) return 'Wikipedia'
    return host
  } catch {
    return 'the source'
  }
}

const SCOPES: readonly string[] = ['city', 'region', 'country']

/** GET /destinations/:slug/foods: city specialities, then the region's, then the country's. */
export async function fetchFoods(slug: string, signal: AbortSignal): Promise<LocalFood[]> {
  const { data } = await apiGet(`/destinations/${encodeURIComponent(slug)}/foods`, { signal })
  if (!Array.isArray(data)) throw invalid('local foods')
  return data.flatMap((item): LocalFood[] => {
    if (
      !isRecord(item) ||
      typeof item.id !== 'string' ||
      typeof item.name !== 'string' ||
      typeof item.description !== 'string'
    ) {
      return []
    }
    const https = (value: unknown) =>
      typeof value === 'string' && value.startsWith('https://') ? value : null
    const scope = (SCOPES.includes(item.scope as string) ? item.scope : 'country') as FoodScope
    const region = typeof item.region === 'string' && item.region !== '' ? item.region : null
    const imageUrl = https(item.imageUrl)
    return [
      {
        id: item.id,
        name: item.name,
        description: item.description,
        scope,
        region,
        sourceUrl: https(item.sourceUrl),
        imageUrl,
        imageAttribution:
          imageUrl !== null && typeof item.imageAttribution === 'string'
            ? item.imageAttribution
            : null,
      },
    ]
  })
}

export function useFoods(slug: string | null) {
  return useApiData(slug, (signal) => fetchFoods(slug ?? '', signal))
}
