import { useRef } from 'react'
import { useFavorites } from '../../favorites/favoritesContext.ts'
import {
  type Place,
  foodScopeLabel,
  useCategoryPlaces,
  useDestinationPhotos,
  useFoods,
} from '../../destinations/media.ts'
import { STATUS_LABEL, tripCountdown, tripDays } from '../tripInsights.ts'
import { RoleChip } from '../sharing/RoleChip.tsx'
import { type Trip, canEditTrip, formatTripDates, isTripOwner, tripStatus } from '../types.ts'
import { ShareTripButton, TripPhoto, TripPhotoCredit } from '../pages/TripCard.tsx'

/**
 * Travel Memories: each trip as a page of a travel journal, with a photo collage of its cities,
 * dates, the cities in order (saved ones marked), what its first city is known for, and the
 * trip's actions (open, edit for owners and editors, share).
 */
export function TravelMemories({
  trips,
  highlightId,
  namedId,
  onOpen,
  onEdit,
  onAddCity,
}: {
  trips: Trip[]
  highlightId: string | null
  /** The trip whose photo came back from its journey (keeps its view-transition name). */
  namedId: string | null
  onOpen: (trip: Trip, cover: HTMLElement | null) => void
  onEdit: (trip: Trip) => void
  onAddCity: (trip: Trip) => void
}) {
  return (
    <ol className="ja-memories">
      {trips.map((trip, index) => (
        <MemoryCard
          key={trip.id}
          trip={trip}
          flip={index % 2 === 1}
          highlighted={highlightId === trip.id}
          named={namedId === trip.id}
          onOpen={onOpen}
          onEdit={onEdit}
          onAddCity={onAddCity}
        />
      ))}
    </ol>
  )
}

function MemoryCard({
  trip,
  flip,
  highlighted,
  named,
  onOpen,
  onEdit,
  onAddCity,
}: {
  trip: Trip
  flip: boolean
  highlighted: boolean
  named: boolean
  onOpen: (trip: Trip, cover: HTMLElement | null) => void
  onEdit: (trip: Trip) => void
  onAddCity: (trip: Trip) => void
}) {
  const favorites = useFavorites()
  const coverRef = useRef<HTMLDivElement | null>(null)
  const status = tripStatus(trip)
  const countries = [...new Set(trip.destinations.map((city) => city.country))]
  const days = tripDays(trip)
  const first = trip.destinations[0] ?? null
  const open = () =>
    onOpen(trip, coverRef.current?.querySelector<HTMLElement>('[data-trip-cover]') ?? null)

  return (
    <li
      data-trip-id={trip.id}
      data-highlighted={highlighted || undefined}
      className={`ja-memory ${flip ? 'ja-memory-flip' : ''}`}
    >
      <div className="ja-collage" ref={coverRef}>
        <button
          type="button"
          onClick={open}
          className="ja-collage-main"
          tabIndex={-1}
          aria-hidden="true"
        >
          <TripPhoto
            trip={trip}
            large
            className="absolute inset-0"
            style={named ? { viewTransitionName: `trip-${trip.id}` } : undefined}
          />
        </button>
        {trip.destinations.slice(1, 3).map((city, index) => (
          <CityPolaroid key={city.id} slug={city.cityId} name={city.name} tilt={index} />
        ))}
        <TripPhotoCredit trip={trip} large className="ja-collage-credit" />
      </div>

      <div className="ja-memory-body">
        <div className="flex flex-wrap items-center gap-2">
          <p className="ja-eyebrow">
            {countries.length > 0 ? countries.join(' · ') : 'No country yet'}
          </p>
          <span className="ja-stamp" data-status={status}>
            {STATUS_LABEL[status]}
          </span>
          {!isTripOwner(trip) && <RoleChip role={trip.role} shared className="ja-role" />}
        </div>
        <h3 className="ja-serif text-[clamp(1.8rem,3vw,2.5rem)] leading-[1.02]">
          <button type="button" onClick={open} className="text-left hover:underline">
            {trip.name}
          </button>
        </h3>
        <p className="ja-muted text-sm">
          {formatTripDates(trip)} · {days} {days === 1 ? 'day' : 'days'}
          {status !== 'completed' && <> · {tripCountdown(trip)}</>}
        </p>

        {trip.destinations.length === 0 ? (
          <p className="ja-muted text-sm italic">No cities added to this trip yet.</p>
        ) : (
          <ol className="ja-stops" aria-label="Cities in order">
            {trip.destinations.map((city, index) => (
              <li key={city.id}>
                <span aria-hidden="true" className="ja-stop-number">
                  {index + 1}
                </span>
                {city.name}
                {favorites.isSaved(city.cityId) && (
                  <span className="ja-saved" title="In your saved destinations">
                    ♥<span className="sr-only"> saved</span>
                  </span>
                )}
              </li>
            ))}
          </ol>
        )}

        {first !== null && (
          <CityHighlights
            slug={first.cityId}
            place={{ name: first.name, country: first.country, countryCode: first.countryCode }}
          />
        )}

        <div className="ja-actions">
          <button type="button" onClick={open} className="ja-button-primary">
            Open journey<span className="sr-only">: {trip.name}</span>
          </button>
          {canEditTrip(trip) && (
            <button type="button" onClick={() => onAddCity(trip)} className="ja-button">
              + Add a city<span className="sr-only"> to {trip.name}</span>
            </button>
          )}
          {canEditTrip(trip) && (
            <button type="button" onClick={() => onEdit(trip)} className="ja-button">
              Edit<span className="sr-only"> {trip.name}</span>
            </button>
          )}
          <ShareTripButton trip={trip} className="ja-button" />
        </div>
      </div>
    </li>
  )
}

/** A small photo of another city of the trip, only from the verified (Wikimedia) set. */
function CityPolaroid({ slug, name, tilt }: { slug: string; name: string; tilt: number }) {
  const photos = useDestinationPhotos(slug, name)
  const photo = photos.data?.find((item) => item.provider === 'wikimedia') ?? null
  if (photo === null) return null
  return (
    <figure className="ja-polaroid" data-tilt={tilt}>
      <img src={photo.thumbnailUrl || photo.url} alt={photo.altText || name} loading="lazy" />
      <figcaption>{name}</figcaption>
    </figure>
  )
}

/** Two dishes and two sights of the trip's first city, from the same APIs as Discover. */
function CityHighlights({
  slug,
  place,
}: {
  slug: string
  place: { name: string; country: string; countryCode: string }
}) {
  const foods = useFoods(slug)
  const sights = useCategoryPlaces(slug, 'attraction', 3)
  const history = useCategoryPlaces(slug, 'historic', 3)
  const dishes = (foods.data ?? []).slice(0, 2)
  const places: Place[] = []
  for (const item of [...(history.data?.places ?? []), ...(sights.data?.places ?? [])]) {
    if (places.length < 2 && !places.some((known) => known.name === item.name)) places.push(item)
  }
  const foodsLoading = foods.data === null && foods.error === null
  const placesLoading =
    places.length === 0 &&
    [sights, history].some((result) => result.data === null && result.error === null)

  return (
    <dl className="ja-highlights">
      <div>
        <dt className="ja-label">Flavours of {place.name}</dt>
        <dd>
          {foodsLoading ? (
            <span className="ja-skeleton" aria-hidden="true" />
          ) : dishes.length === 0 ? (
            <span className="ja-muted">None recorded yet</span>
          ) : (
            dishes.map((food) => (
              <span key={food.id} className="block truncate" title={foodScopeLabel(food, place)}>
                {food.name}
              </span>
            ))
          )}
        </dd>
      </div>
      <div>
        <dt className="ja-label">Worth seeing</dt>
        <dd>
          {placesLoading ? (
            <span className="ja-skeleton" aria-hidden="true" />
          ) : places.length === 0 ? (
            <span className="ja-muted">None found nearby</span>
          ) : (
            places.map((item) => (
              <span key={item.id} className="block truncate">
                {item.name}
              </span>
            ))
          )}
        </dd>
      </div>
    </dl>
  )
}
