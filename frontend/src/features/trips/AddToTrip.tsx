import { useState } from 'react'
import { CheckIcon, PlusIcon } from '../../components/icons.tsx'
import { toApiError } from '../../lib/api/client.ts'
import { useAuth } from '../auth/authContext.ts'
import { describeTripError } from './api.ts'
import { useTrips } from './tripsContext.ts'
import { canEditTrip, formatTripDates } from './types.ts'

/** The "Plan a trip" part of the destination panel: a new trip with this city, or add it to one. */
export function AddToTrip({ destination }: { destination: { id: string; name: string } }) {
  const { status } = useAuth()
  const trips = useTrips()
  const [busy, setBusy] = useState<string | null>(null)
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null)
  // Trips shared as viewer cannot take new cities: they are not offered here.
  const items = (trips.items ?? []).filter(canEditTrip)

  async function add(tripId: string, tripName: string) {
    if (busy !== null) return
    setBusy(tripId)
    setMessage(null)
    try {
      await trips.addCity(tripId, destination.id)
      setMessage({ text: `${destination.name} was added to ${tripName}.`, error: false })
    } catch (caught) {
      setMessage({ text: describeTripError(toApiError(caught)), error: true })
    } finally {
      setBusy(null)
    }
  }

  const newTrip = (
    <button
      type="button"
      onClick={() => trips.openPlanner({ kind: 'create', destination })}
      className="mt-1 flex h-10 items-center gap-2 self-start rounded-full bg-accent px-4 font-bold text-white hover:bg-accent-strong"
    >
      <PlusIcon className="size-4" strokeWidth="2.6" />
      New trip with {destination.name}
    </button>
  )

  if (status !== 'signed-in') {
    return (
      <>
        <p className="leading-6 text-ink-muted">
          Sign in to plan a trip to {destination.name} with your dates and stops.
        </p>
        {newTrip}
      </>
    )
  }

  return (
    <>
      {trips.isLoading && trips.items === null ? (
        <p className="text-ink-muted">Loading your trips…</p>
      ) : items.length > 0 ? (
        <>
          <p className="font-bold text-navy">Add {destination.name} to a trip</p>
          <ul className="flex flex-col gap-1">
            {items.map((trip) => {
              const added = trip.destinations.some((city) => city.cityId === destination.id)
              return (
                <li
                  key={trip.id}
                  className="flex items-center gap-2 rounded-xl bg-surface/80 px-3 py-2"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold text-navy">{trip.name}</span>
                    <span className="block truncate text-xs text-ink-muted">
                      {formatTripDates(trip)}
                    </span>
                  </span>
                  {added ? (
                    <span className="flex items-center gap-1 text-xs font-bold text-brand-text">
                      <CheckIcon className="size-4" strokeWidth="2.8" />
                      Added
                    </span>
                  ) : (
                    <button
                      type="button"
                      disabled={busy !== null}
                      onClick={() => void add(trip.id, trip.name)}
                      className="h-9 shrink-0 rounded-full bg-surface px-3 text-xs font-bold text-navy ring-1 ring-ink/10 hover:bg-sky-light disabled:opacity-60"
                    >
                      {busy === trip.id ? 'Adding…' : 'Add'}
                      <span className="sr-only"> to {trip.name}</span>
                    </button>
                  )}
                </li>
              )
            })}
          </ul>
        </>
      ) : (
        <p className="leading-6 text-ink-muted">
          {trips.error !== null
            ? describeTripError(trips.error)
            : `Start your first trip with ${destination.name}.`}
        </p>
      )}
      {message !== null && (
        <p
          role={message.error ? 'alert' : 'status'}
          className={message.error ? 'text-rose-900' : 'text-navy'}
        >
          {message.text}
        </p>
      )}
      {newTrip}
    </>
  )
}
