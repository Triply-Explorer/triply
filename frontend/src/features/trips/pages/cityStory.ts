import { useEffect, useState } from 'react'
import {
  type DestinationPhoto,
  type LocalFood,
  type Place,
  foodScopeLabel,
  useCategoryPlaces,
  useDestinationPhotos,
  useFoods,
} from '../../destinations/media.ts'
import { type CardPhoto, foodPhoto, placePhoto } from '../journey/cardPhotos.ts'
import type { TripDestination } from '../types.ts'

/**
 * "The soul of the city": the moments My Trips' film shows beside a city's name, from what
 * TRIPLY already knows about the city, nothing written for the film:
 *
 * - Local Foods (GET /destinations/:slug/foods): only the city's own and its region's dishes
 *   and products (scope "city" / "region"); dishes of the whole country are left out, they do
 *   not tell this city apart.
 * - Discover's places (GET /destinations/:slug/places): historic places, attractions and nature
 *   (peaks, lakes, beaches, national parks), the city and, once the backend has it, its whole
 *   area (province).
 * - Photos only where Discover's own rules tie one to the item (journey/cardPhotos.ts): a
 *   place's Wikidata item within 250 m whose name matches, a dish's curated Commons file or the
 *   page image of the Wikipedia article its source points to. Nothing is matched by a guess.
 *
 * What the city is curated as famous for comes first (featuredRank, per city), then registered
 * geographical-indication products, then the city's own dishes before
 * its region's. Moments take turns: a flavour, a piece of history, nature, a landmark. A dish or
 * product without a photo still has its real name, description and source, so it appears set in
 * type; a place appears only with its photo. Then the city's curated Commons photos. Nothing is
 * shown twice: a city with little verified content gets fewer moments (at least one, "More to
 * discover"), and the film is that much shorter.
 */

export interface StoryPhoto {
  src: string
  credit: string
  license: string | null
  /** Where the credit links (the file's or the photo's own page). */
  sourceUrl: string | null
  /** "Photo by … on Unsplash" style credit, for the city's own photos. */
  destination: DestinationPhoto | null
  position: string | null
}

/** What a moment is about; the film gives each its own colour and mark. */
export type MomentKind = 'food' | 'history' | 'landmark' | 'nature' | 'city' | 'none'

export interface StoryMoment {
  kind: MomentKind
  /** "Geographical indication", "Local flavour", "History", "Landmark", "Nature", "Around Aydın". */
  category: string
  name: string
  /** One short line: where it belongs or what it is ("From Aydın Province", "Ancient city"). */
  detail: string | null
  description: string | null
  photo: StoryPhoto | null
}

const PLACE_LOOKUPS = 6
const FOOD_LOOKUPS = 4
/** The area search keeps answering "pending" for a while; this long is waited for it. */
const AREA_WAIT_MS = 12_000

function fromCard(photo: CardPhoto): StoryPhoto {
  return {
    src: photo.src,
    credit: photo.credit,
    license: photo.license,
    sourceUrl: photo.sourceUrl,
    destination: null,
    position: null,
  }
}

function fromDestination(photo: DestinationPhoto): StoryPhoto {
  return {
    src: photo.url,
    credit: photo.photographer,
    license: photo.license,
    sourceUrl: photo.sourceUrl,
    destination: photo,
    position: photo.position,
  }
}

const sentence = (text: string) => text.charAt(0).toLocaleUpperCase('en') + text.slice(1)

function isRegistry(food: LocalFood): boolean {
  try {
    return food.sourceUrl !== null && new URL(food.sourceUrl).hostname === 'ci.turkpatent.gov.tr'
  } catch {
    return false
  }
}

function distanceLine(place: Place, city: string): string {
  const km = place.distance / 1000
  if (km < 1) return `In the heart of ${city}`
  return `${km < 10 ? km.toFixed(1) : Math.round(km)} km from ${city}'s centre`
}

/** What the city is famous for first (its curated rank), then registered products, then its own. */
function foodRank(food: LocalFood): number {
  return (isRegistry(food) ? 2 : 0) + (food.scope === 'city' ? 1 : 0)
}

const featured = (food: LocalFood) => food.featuredRank ?? Number.POSITIVE_INFINITY
/** Featured first by rank; then foodRank; then the API's order (`order`). */
function byFame(a: { food: LocalFood; order: number }, b: { food: LocalFood; order: number }) {
  const rank = featured(a.food) - featured(b.food)
  return (Number.isNaN(rank) ? 0 : rank) || foodRank(b.food) - foodRank(a.food) || a.order - b.order
}

async function resolve(
  city: TripDestination,
  max: number,
  foods: LocalFood[],
  history: Place[],
  landmarks: Place[],
  nature: Place[],
  cityPhotos: DestinationPhoto[],
): Promise<StoryMoment[]> {
  const local = foods
    .filter((food) => food.scope !== 'country')
    .map((food, order) => ({ food, order }))
    .sort(byFame)
    .slice(0, FOOD_LOOKUPS)
    .map(({ food }) => food)
  const seen = new Set<string>()
  const unique = (places: Place[]) =>
    places.filter((place) => !seen.has(place.name) && seen.add(place.name)).slice(0, PLACE_LOOKUPS)
  const historic = unique(history)
  const notable = unique(landmarks)
  const natural = unique(nature)
  const nothing = () => null
  const [foodPhotos, historicPhotos, landmarkPhotos, naturePhotos] = await Promise.all([
    Promise.all(local.map((food) => foodPhoto(food).catch(nothing))),
    Promise.all(historic.map((place) => placePhoto(place).catch(nothing))),
    Promise.all(notable.map((place) => placePhoto(place).catch(nothing))),
    Promise.all(natural.map((place) => placePhoto(place).catch(nothing))),
  ])
  const place = { name: city.name, country: city.country, countryCode: city.countryCode }

  // Every local dish and product is real (its name, place, words and source), so one without a
  // photo is still a moment, set in type. Within the same rank the photographed come first.
  const flavours: StoryMoment[] = local
    .map((food, index) => ({ food, photo: foodPhotos[index] ?? null, order: index }))
    .sort(
      (a, b) =>
        featured(a.food) - featured(b.food) ||
        foodRank(b.food) - foodRank(a.food) ||
        Number(b.photo !== null) - Number(a.photo !== null) ||
        a.order - b.order,
    )
    .map(({ food, photo }) => ({
      kind: 'food' as const,
      category: isRegistry(food) ? 'Geographical indication' : 'Local flavour',
      name: food.name,
      detail: isRegistry(food)
        ? `${foodScopeLabel(food, place)} · Registered product`
        : foodScopeLabel(food, place),
      description: food.description,
      photo: photo === null ? null : fromCard(photo),
    }))
  // Places only with a photo tied to them: a bare map pin says little about a city.
  const placeMoments = (
    list: Place[],
    photos: (CardPhoto | null)[],
    kind: 'history' | 'landmark' | 'nature',
    category: string,
  ) =>
    list.flatMap((item, index): StoryMoment[] => {
      const photo = photos[index]
      if (!photo) return []
      return [
        {
          kind,
          category,
          name: item.name,
          detail:
            photo.description !== null
              ? sentence(photo.description)
              : distanceLine(item, city.name),
          description: item.description,
          photo: fromCard(photo),
        },
      ]
    })
  const groups = [
    flavours.slice(0, Math.ceil(max / 2)),
    placeMoments(historic, historicPhotos, 'history', 'History'),
    placeMoments(natural, naturePhotos, 'nature', 'Nature'),
    placeMoments(notable, landmarkPhotos, 'landmark', 'Landmark'),
  ]

  // Taking turns: a flavour, a piece of history, nature, a landmark, then round again.
  const moments: StoryMoment[] = []
  for (
    let round = 0;
    moments.length < max && groups.some((group) => group.length > round);
    round++
  ) {
    for (const group of groups) {
      const moment = group[round]
      if (moment !== undefined && moments.length < max) moments.push(moment)
    }
  }
  // The city's own photos (the film's backdrop uses the second one, so these start elsewhere).
  // Only the curated Commons ones: an Unsplash search hit for the name is not known to be there.
  for (const photo of [cityPhotos[2], cityPhotos[3], cityPhotos[0], cityPhotos[4]]) {
    if (moments.length >= max) break
    if (photo === undefined || photo.provider !== 'wikimedia') continue
    moments.push({
      kind: 'city',
      category: `Around ${city.name}`,
      name: city.name,
      detail: city.country,
      description: null,
      photo: fromDestination(photo),
    })
  }
  // Nothing verified: one honest moment, never the same one again and again.
  if (moments.length === 0) {
    moments.push({
      kind: 'none',
      category: 'More to discover',
      name: city.name,
      detail: city.country,
      description: `Open the journey to explore ${city.name}: TRIPLY has no verified photos of its sights yet.`,
      photo: null,
    })
  }
  return moments
}

/**
 * Up to `max` moments of one city, looked up once `active` (its trip is near the screen): as
 * many as it has verified content for, never fewer than one. null while they are being gathered.
 */
export function useCityStory(
  city: TripDestination,
  max: number,
  active: boolean,
): StoryMoment[] | null {
  const slug = active ? city.cityId : null
  const foods = useFoods(slug)
  const history = useCategoryPlaces(slug, 'historic', 8)
  const landmarks = useCategoryPlaces(slug, 'attraction', 8)
  const nature = useCategoryPlaces(slug, 'nature', 8)
  const photos = useDestinationPhotos(slug, city.name)
  const [waited, setWaited] = useState(false)
  const [moments, setMoments] = useState<{ key: string; list: StoryMoment[] } | null>(null)

  useEffect(() => {
    if (slug === null) return
    const timer = window.setTimeout(() => setWaited(true), AREA_WAIT_MS)
    return () => window.clearTimeout(timer)
  }, [slug])

  const done = (result: { data: unknown; error: unknown }) =>
    result.data !== null || result.error !== null
  const areaDone = (result: typeof history) =>
    result.error !== null || (result.data !== null && (result.data.area !== 'pending' || waited))
  const ready =
    slug !== null &&
    done(foods) &&
    done(photos) &&
    areaDone(history) &&
    areaDone(landmarks) &&
    areaDone(nature)

  const foodList = foods.data ?? []
  const historyList = history.data?.places ?? []
  const landmarkList = landmarks.data?.places ?? []
  const natureList = nature.data?.places ?? []
  const photoList = photos.data ?? []
  const key = ready
    ? [
        city.cityId,
        max,
        foodList.map((food) => food.id).join(),
        historyList.map((place) => place.id).join(),
        landmarkList.map((place) => place.id).join(),
        natureList.map((place) => place.id).join(),
        photoList.map((photo) => photo.id).join(),
      ].join('|')
    : null

  useEffect(() => {
    if (key === null) return
    let cancelled = false
    void resolve(city, max, foodList, historyList, landmarkList, natureList, photoList).then(
      (list) => {
        if (!cancelled) setMoments({ key, list })
      },
    )
    return () => {
      cancelled = true
    }
    // The key names everything the lists hold.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  // Once found, the moments stay (also while a newer area answer is being looked at).
  return moments?.list ?? null
}
