import { useEffect, useEffectEvent, useState } from 'react'
import { apiGet } from '../../lib/api/client.ts'
import { isRecord } from '../../lib/api/guards.ts'
import { useApiData } from '../../lib/api/useApiData.ts'
import {
  type PlaceCategory,
  useCategoryPlaces,
  useDestinationPhotos,
  useFoods,
} from '../../features/destinations/media.ts'
import { type CardPhoto, foodPhoto, placePhoto } from '../../features/trips/journey/cardPhotos.ts'
import type { TripDestination } from '../../features/trips/types.ts'

/**
 * Data of the cabin prototype. Nothing here is specific to one city: the city comes from the
 * URL, the windows look out on that city's own verified place photos (cardPhotos.ts) and,
 * where none is verified, on the city's own photo from the destination photo service.
 */

export type WindowCategory = Exclude<PlaceCategory, 'attraction'> | 'food'

export interface StockPhoto {
  src: string
  credit: string
  license: string
  licenseUrl: string
  sourceUrl: string
}

/** The cabin: an empty wide-body business cabin (Wikimedia Commons, no people). */
export const CABIN_PHOTO: StockPhoto = {
  src: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/3/30/DFC_6359_Empty_business_class_cabin_aboard_a_wide-body_aircraft_featuring_rows_of_individual_seats_with_personal_entertainment_screens_and_soft_purple-toned_lighting_throughout_the_aisle.jpg/1920px-thumbnail.jpg',
  credit: 'PattayaPatrol',
  license: 'CC BY-SA 4.0',
  licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0',
  sourceUrl:
    'https://commons.wikimedia.org/wiki/File:DFC_6359_Empty_business_class_cabin_aboard_a_wide-body_aircraft_featuring_rows_of_individual_seats_with_personal_entertainment_screens_and_soft_purple-toned_lighting_throughout_the_aisle.jpg',
}

/** The sky outside every window: a sea of clouds photographed from an airliner. */
export const CLOUDS_PHOTO: StockPhoto = {
  src: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/c/c5/Soaring_between_the_clouds_%2817574894754%29.jpg/1920px-Soaring_between_the_clouds_%2817574894754%29.jpg',
  credit: 'Lenny K Photography',
  license: 'CC BY 2.0',
  licenseUrl: 'https://creativecommons.org/licenses/by/2.0',
  sourceUrl: 'https://commons.wikimedia.org/wiki/File:Soaring_between_the_clouds_(17574894754).jpg',
}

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

/** What one window looks out on. */
export interface WindowView {
  /** "place": a verified photo of one listed place or dish; "city": the city's own photo. */
  kind: 'place' | 'city'
  src: string
  preview: string | null
  /** What the photo shows (a place, a dish or the city). */
  caption: string
  credit: string
  license: string | null
  sourceUrl: string | null
}

export interface WindowState {
  view: WindowView | null
  /** How many places or dishes the category has (null while loading). */
  count: number | null
}

/** Places tried per window before falling back to the city photo (Wikimedia's budget). */
const MAX_TRIES = 5

interface Candidate {
  name: string
  load: () => Promise<CardPhoto | null>
}

/** The view of one window: the first listed item with a verified photo, else the city. */
export function useWindowView(
  city: TripDestination,
  category: WindowCategory,
  index: number,
): WindowState {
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
      view: {
        kind: 'place',
        src: photo.src,
        preview: photo.preview,
        caption: found.caption,
        credit: photo.credit,
        license: photo.license,
        sourceUrl: photo.sourceUrl,
      },
    }
  }

  // No verified photo (or none listed): the city itself, a different photo per window.
  const settled = failed || (listed && (candidates.length === 0 || found?.key === key))
  const photos = cityPhotos.data ?? []
  if (!settled || photos.length === 0) return { count, view: null }
  const photo = photos[index % photos.length]
  return {
    count,
    view: {
      kind: 'city',
      src: photo.url,
      preview: photo.thumbnailUrl,
      caption: city.name,
      credit: photo.photographer,
      license: photo.license ?? (photo.provider === 'unsplash' ? 'Unsplash License' : null),
      sourceUrl: photo.sourceUrl,
    },
  }
}
