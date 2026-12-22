import { useState } from 'react'
import { CheckIcon, PlusIcon, SuitcaseIcon } from '../../components/icons.tsx'
import { ApiError } from '../../lib/api/client.ts'
import { useAuth } from '../auth/authContext.ts'
import { describeTripError } from './api.ts'
import { useTrips } from './tripsContext.ts'
import { MAX_TRIP_NAME_LENGTH, validateDraft } from './types.ts'

function isoDay(offsetDays: number): string {
  const date = new Date()
  date.setDate(date.getDate() + offsetDays)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

/**
 * "Plan a trip" inside the destination panel: add this destination to one of the user's trips,
 * or start a new trip with it. The new route then glows on the dashboard globe.
 * `compact`: only the quick "new trip" form (next to AddToTrip, which lists the trips and
 * handles signing in).
 */
export function PlanTripForm({
  destinationId,
  name,
  compact = false,
}: {
  destinationId: string
  name: string
  compact?: boolean
}) {
  const { status, openDialog } = useAuth()
  const trips = useTrips()
  const [title, setTitle] = useState(`${name} trip`)
  const [startDate, setStartDate] = useState(isoDay(30))
  const [endDate, setEndDate] = useState(isoDay(34))
  const [busy, setBusy] = useState<string | null>(null)
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null)
  const list = compact ? [] : (trips.items ?? [])

  if (status !== 'signed-in') {
    if (compact) return null
    return (
      <div className="flex flex-col items-start gap-2">
        <p className="leading-6 text-ink-muted">
          Sign in to plan a trip to {name} and see its route glow on your globe.
        </p>
        <button
          type="button"
          onClick={() => openDialog('sign-in', `Sign in to plan a trip to ${name}.`)}
          className="h-10 rounded-full bg-accent px-4 font-bold text-white hover:bg-accent-strong"
        >
          Sign in
        </button>
      </div>
    )
  }

  async function addTo(tripId: string, tripTitle: string) {
    setBusy(tripId)
    setMessage(null)
    try {
      await trips.addCity(tripId, destinationId)
      setMessage({ tone: 'ok', text: `${name} was added to “${tripTitle}”.` })
    } catch (caught) {
      const conflict = caught instanceof ApiError && caught.status === 409
      setMessage({
        tone: 'error',
        text: conflict
          ? `${name} is already in “${tripTitle}”.`
          : caught instanceof ApiError
            ? describeTripError(caught)
            : 'That did not work. Please try again.',
      })
    } finally {
      setBusy(null)
    }
  }

  async function createNew() {
    const draft = { name: title, startDate, endDate }
    const errors = validateDraft(draft)
    const firstError = errors.name ?? errors.startDate ?? errors.endDate
    if (firstError !== undefined) {
      setMessage({ tone: 'error', text: firstError })
      return
    }
    setBusy('new')
    setMessage(null)
    try {
      const created = await trips.create(draft, [destinationId])
      setMessage({
        tone: 'ok',
        text: `“${created.name}” was created. Its route is on your dashboard.`,
      })
    } catch (caught) {
      setMessage({
        tone: 'error',
        text:
          caught instanceof ApiError
            ? describeTripError(caught)
            : 'The trip could not be created. Please try again.',
      })
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="flex flex-col gap-3">
      {list.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <p className="font-bold text-navy">Add {name} to a trip</p>
          <ul className="flex flex-col gap-1">
            {list.map((trip) => {
              const inTrip = trip.destinations.some((city) => city.cityId === destinationId)
              return (
                <li key={trip.id}>
                  <button
                    type="button"
                    disabled={inTrip || busy !== null}
                    onClick={() => void addTo(trip.id, trip.name)}
                    className="flex h-10 w-full items-center gap-2 rounded-xl bg-surface px-3 text-left font-semibold text-navy ring-1 ring-ink/10 hover:ring-accent disabled:cursor-default disabled:opacity-70 disabled:hover:ring-ink/10"
                  >
                    {inTrip ? (
                      <CheckIcon className="size-4 text-emerald-700" strokeWidth="2.6" />
                    ) : (
                      <SuitcaseIcon className="size-4 text-brand" />
                    )}
                    <span className="truncate">{trip.name}</span>
                    <span className="ml-auto shrink-0 text-xs font-normal text-ink-muted">
                      {inTrip ? 'Added' : `${trip.destinations.length} stops`}
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
        </div>
      )}

      <form
        onSubmit={(event) => {
          event.preventDefault()
          void createNew()
        }}
        className="flex flex-col gap-2"
      >
        <p className="font-bold text-navy">
          {compact
            ? 'Or start one right here'
            : list.length > 0
              ? 'Or start a new trip'
              : `Start a trip to ${name}`}
        </p>
        <label className="flex flex-col gap-1 text-xs font-semibold text-ink-muted">
          Trip name
          <input
            value={title}
            maxLength={MAX_TRIP_NAME_LENGTH}
            onChange={(event) => setTitle(event.target.value)}
            className="h-10 rounded-xl bg-surface px-3 text-sm font-medium text-navy ring-1 ring-ink/15"
          />
        </label>
        <div className="grid grid-cols-2 gap-2">
          <label className="flex flex-col gap-1 text-xs font-semibold text-ink-muted">
            From
            <input
              type="date"
              value={startDate}
              onChange={(event) => setStartDate(event.target.value)}
              className="h-10 rounded-xl bg-surface px-2 text-sm text-navy ring-1 ring-ink/15"
            />
          </label>
          <label className="flex flex-col gap-1 text-xs font-semibold text-ink-muted">
            To
            <input
              type="date"
              value={endDate}
              min={startDate}
              onChange={(event) => setEndDate(event.target.value)}
              className="h-10 rounded-xl bg-surface px-2 text-sm text-navy ring-1 ring-ink/15"
            />
          </label>
        </div>
        <button
          type="submit"
          disabled={busy !== null}
          className="mt-1 flex h-10 items-center justify-center gap-2 rounded-full bg-accent font-bold text-white hover:bg-accent-strong disabled:opacity-60"
        >
          <PlusIcon className="size-4" strokeWidth="2.6" />
          Create trip
        </button>
      </form>

      {message !== null && (
        <p
          role={message.tone === 'error' ? 'alert' : 'status'}
          className={message.tone === 'error' ? 'text-rose-900' : 'font-semibold text-emerald-800'}
        >
          {message.text}
        </p>
      )}
    </div>
  )
}
