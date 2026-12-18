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

export type PlaceCategory = 'attraction' | 'museum' | 'restaurant' | 'cafe'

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

export interface PlacesResult {
  places: Place[]
  attribution: Attribution[]
}

export interface Guide {
  text: string
  source: 'wikipedia' | 'curated' | 'generated'
  sourceUrl: string | null
  title: string | null
  attribution: Attribution[]
}

const PLACE_CATEGORIES: readonly string[] = ['attraction', 'museum', 'restaurant', 'cafe']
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

/** GET /destinations/:slug/places: attractions, museums, restaurants and cafés nearby. */
export async function fetchPlaces(slug: string, signal: AbortSignal): Promise<PlacesResult> {
  const { data, meta } = await apiGet(`/destinations/${encodeURIComponent(slug)}/places`, {
    signal,
    params: { limit: 20 },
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
  return { places, attribution: isRecord(meta) ? toAttributions(meta.attribution) : [] }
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

export function useGuide(slug: string | null) {
  return useApiData(slug, (signal) => fetchGuide(slug ?? '', signal))
}

/** A curated traditional dish (GET /destinations/:slug/foods). */
export interface LocalFood {
  id: string
  name: string
  description: string
  /** "city": a speciality of this destination; "country": a dish of its whole country. */
  scope: 'city' | 'country'
  sourceUrl: string | null
}

/** GET /destinations/:slug/foods: city specialities first, then the country's dishes. */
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
    const sourceUrl =
      typeof item.sourceUrl === 'string' && item.sourceUrl.startsWith('https://')
        ? item.sourceUrl
        : null
    return [
      {
        id: item.id,
        name: item.name,
        description: item.description,
        scope: item.scope === 'city' ? 'city' : 'country',
        sourceUrl,
      },
    ]
  })
}

export function useFoods(slug: string | null) {
  return useApiData(slug, (signal) => fetchFoods(slug ?? '', signal))
}
