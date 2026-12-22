import { useRef } from 'react'
import { TriplyAiMark } from '../../ai/TriplyAiMark.tsx'
import { useDestinationPhotos } from '../../destinations/media.ts'
import { type Trip, canEditTrip, formatTripDates } from '../types.ts'
import { RouteLine, ShareTripButton, TripPhoto, TripPhotoCredit } from '../pages/TripCard.tsx'
import { useScrollEntrance } from '../pages/midnightMotion.ts'

/**
 * The other trips, below the calendar and the featured journey: cinematic photographs with a
 * glass panel for the name, dates and route, and the existing actions for opening, editing,
 * adding a city and sharing a trip. Each card enters from the right whenever it scrolls into
 * view, and again after it has left (see useScrollEntrance).
 */
export function TravelMemories({
  trips,
  highlightId,
  namedId,
  onOpen,
  onEdit,
  onAddCity,
  onItinerary,
  transitionComplete,
}: {
  trips: Trip[]
  highlightId: string | null
  /** The trip whose photo came back from its journey (keeps its view-transition name). */
  namedId: string | null
  onOpen: (trip: Trip, cover: HTMLElement | null) => void
  onEdit: (trip: Trip) => void
  onAddCity: (trip: Trip) => void
  onItinerary: (trip: Trip) => void
  transitionComplete: boolean
}) {
  return (
    <ol className="mt-memories">
      {trips.map((trip, index) => (
        <MemoryCard
          key={trip.id}
          trip={trip}
          highlighted={highlightId === trip.id}
          named={namedId === trip.id}
          column={index % 2}
          animationReady={transitionComplete}
          onOpen={onOpen}
          onEdit={onEdit}
          onAddCity={onAddCity}
          onItinerary={onItinerary}
        />
      ))}
    </ol>
  )
}

function MemoryCard({
  trip,
  highlighted,
  named,
  column,
  animationReady,
  onOpen,
  onEdit,
  onAddCity,
  onItinerary,
}: {
  trip: Trip
  highlighted: boolean
  named: boolean
  /** Its column in the two-column grid: the right one follows a beat later. */
  column: number
  animationReady: boolean
  onOpen: (trip: Trip, cover: HTMLElement | null) => void
  onEdit: (trip: Trip) => void
  onAddCity: (trip: Trip) => void
  onItinerary: (trip: Trip) => void
}) {
  const coverRef = useRef<HTMLDivElement | null>(null)
  const [cardRef, entered] = useScrollEntrance<HTMLLIElement>(animationReady)
  const open = () =>
    onOpen(trip, coverRef.current?.querySelector<HTMLElement>('[data-trip-cover]') ?? null)
  const editable = canEditTrip(trip)

  return (
    <li
      ref={cardRef}
      data-trip-id={trip.id}
      data-entered={entered ? '' : undefined}
      style={{ ['--mt-enter-delay' as string]: `${column * 130}ms` }}
      className="mt-enter"
    >
      <article className="mt-mem" data-highlighted={highlighted || undefined}>
        <div className="mt-mem-photo" ref={coverRef}>
          <button
            type="button"
            onClick={open}
            className="mt-mem-photo-button"
            tabIndex={-1}
            aria-hidden="true"
          >
            <TripPhoto
              trip={trip}
              large
              className="absolute inset-0"
              imageClassName="mt-mem-img"
              style={named ? { viewTransitionName: `trip-${trip.id}` } : undefined}
            />
          </button>
          <span aria-hidden="true" className="mt-mem-shade" />
          {trip.destinations.length > 1 && (
            <div className="mt-mem-polaroids">
              {trip.destinations.slice(1, 3).map((city, index) => (
                <CityPolaroid key={city.id} slug={city.cityId} name={city.name} tilt={index} />
              ))}
            </div>
          )}
          <TripPhotoCredit trip={trip} large className="mt-mem-credit" />
        </div>

        <div className="mt-mem-glass">
          <h3 className="mt-mem-title">
            <button type="button" onClick={open}>
              {trip.name}
            </button>
          </h3>
          <p className="mt-mem-dates">{formatTripDates(trip)}</p>
          <p className="mt-mem-route">
            <RouteLine trip={trip} max={3} />
          </p>

          <div className="mt-mem-actions">
            <button type="button" onClick={open} className="mt-pill mt-pill-gold">
              Open journey<span className="sr-only">: {trip.name}</span>
            </button>
            <button type="button" onClick={() => onItinerary(trip)} className="mt-pill mt-pill-ai">
              <TriplyAiMark className="size-5" />
              View AI itinerary<span className="sr-only">: {trip.name}</span>
            </button>
            {editable && (
              <button type="button" onClick={() => onAddCity(trip)} className="mt-pill">
                + Add a city<span className="sr-only"> to {trip.name}</span>
              </button>
            )}
            {editable && (
              <button type="button" onClick={() => onEdit(trip)} className="mt-pill">
                Edit<span className="sr-only"> {trip.name}</span>
              </button>
            )}
            <ShareTripButton trip={trip} className="mt-pill" />
          </div>
        </div>
      </article>
    </li>
  )
}

/** A small photo of another city of the trip, only from the verified (Wikimedia) set. */
function CityPolaroid({ slug, name, tilt }: { slug: string; name: string; tilt: number }) {
  const photos = useDestinationPhotos(slug, name)
  const photo = photos.data?.find((item) => item.provider === 'wikimedia') ?? null
  if (photo === null) return null
  return (
    <figure className="mt-polaroid" data-tilt={tilt}>
      <img src={photo.thumbnailUrl || photo.url} alt={photo.altText || name} loading="lazy" />
      <figcaption>{name}</figcaption>
    </figure>
  )
}
