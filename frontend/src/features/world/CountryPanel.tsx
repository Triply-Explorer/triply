import { useId, useState } from 'react'
import { ArrowRightIcon, CloseIcon, StampIcon } from '../../components/icons.tsx'
import type { CountryOption } from '../destinations/types.ts'
import { Stamp } from '../passport/Stamp.tsx'
import { usePassport } from '../passport/passportContext.ts'
import { mjGlassButton, mjPrimary, mjSmallGlassButton } from '../trips/pages/midnightUi.tsx'
import { type Trip, formatTripDates } from '../trips/types.ts'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** "14 Jul 2019" from a calendar date (or the date part of a timestamp). */
function readableDate(value: string): string {
  const [year, month, day] = value.slice(0, 10).split('-')
  return `${Number(day)} ${MONTHS[Number(month) - 1] ?? ''} ${year}`
}

const todayLocal = () => {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

/**
 * The page of one country, opened from the map or the passport: its stamp and the completed
 * journeys that went there, or a way to stamp it. Opened from a city on the map, it leads with
 * that city and the completed journeys through it. Uses the passport's own actions (PUT and
 * DELETE of a stamp), nothing else.
 */
export function CountryPanel({
  code,
  name,
  cityId = null,
  countries,
  completed,
  onOpenTrip,
  onClose,
  className = '',
}: {
  code: string
  name: string
  /** A city of a completed trip, when the panel was opened from it. */
  cityId?: string | null
  countries: CountryOption[]
  /** Completed trips, newest first. */
  completed: Trip[]
  onOpenTrip: (tripId: string) => void
  onClose: () => void
  className?: string
}) {
  const id = useId()
  const passport = usePassport()
  const [date, setDate] = useState('')
  const [confirming, setConfirming] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const stamp = passport.passport?.stamps.find((item) => item.countryCode === code) ?? null
  const option = countries.find((item) => item.code === code) ?? null
  const title = stamp?.country ?? option?.name ?? name
  const busy = passport.pending.has(code)
  const city =
    cityId === null
      ? null
      : (completed.flatMap((trip) => trip.destinations).find((stop) => stop.cityId === cityId) ??
        null)
  const journeys = completed
    .map((trip) => ({
      trip,
      stops: trip.destinations.filter((stop) =>
        city === null ? stop.countryCode === code : stop.cityId === city.cityId,
      ),
    }))
    .filter((entry) => entry.stops.length > 0)

  async function addStamp() {
    if (option === null) return
    setMessage(null)
    try {
      await passport.stamp(option.code, option.name, date === '' ? undefined : date)
      setDate('')
    } catch {
      setMessage('The stamp did not work. Please try again.')
    }
  }

  async function removeStamp() {
    setMessage(null)
    try {
      await passport.remove(code)
      setConfirming(false)
    } catch {
      setMessage('That did not work. Please try again.')
    }
  }

  return (
    <section
      aria-labelledby={`${id}-title`}
      className={`mw-panel mw-panel-in flex flex-col gap-5 rounded-[1.6rem] p-5 sm:p-6 ${className}`}
    >
      <header className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1.5">
          <p className="flex items-center gap-2 text-[0.66rem] font-extrabold tracking-[0.28em] text-[#FF9A52] uppercase">
            <span aria-hidden="true" className="h-px w-5 bg-[#F47721]/70" />
            {city !== null
              ? 'On your travel footprint'
              : stamp !== null
                ? 'Passport page'
                : 'Not stamped yet'}
          </p>
          <h3
            id={`${id}-title`}
            className="mt-display truncate text-[1.9rem] leading-none font-medium text-[#F4F7FC]"
          >
            {city?.name ?? title}
          </h3>
          {city !== null ? (
            <p className="text-xs font-semibold text-[#9AAAC0]">
              {title} · {journeys.length} completed {journeys.length === 1 ? 'journey' : 'journeys'}
            </p>
          ) : (
            stamp?.continent != null && (
              <p className="text-xs font-semibold text-[#9AAAC0]">{stamp.continent}</p>
            )
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          className="-mt-1 -mr-1 flex size-9 shrink-0 items-center justify-center rounded-full text-[#9AAAC0] hover:bg-white/10 hover:text-[#F4F7FC]"
        >
          <CloseIcon className="size-4.5" />
          <span className="sr-only">Close {city?.name ?? title}</span>
        </button>
      </header>

      {city !== null && (
        <p className="-mb-2 text-[0.66rem] font-extrabold tracking-[0.24em] text-[#9AAAC0] uppercase">
          Passport · {title}
        </p>
      )}
      {stamp !== null ? (
        <div className="mw-paper flex items-center gap-4 rounded-[1.2rem] p-4">
          <Stamp stamp={stamp} />
          <dl className="mw-paper-ink flex min-w-0 flex-col gap-2 text-sm">
            <div>
              <dt className="text-[0.62rem] font-extrabold tracking-[0.2em] uppercase opacity-70">
                First visit
              </dt>
              <dd className="font-semibold">
                {stamp.firstVisitedOn === null
                  ? 'Date not noted'
                  : readableDate(stamp.firstVisitedOn)}
              </dd>
            </div>
            <div>
              <dt className="text-[0.62rem] font-extrabold tracking-[0.2em] uppercase opacity-70">
                Stamped
              </dt>
              <dd className="font-semibold">{readableDate(stamp.stampedAt)}</dd>
            </div>
          </dl>
        </div>
      ) : option !== null ? (
        <form
          onSubmit={(event) => {
            event.preventDefault()
            void addStamp()
          }}
          className="flex flex-col gap-3"
        >
          <p className="text-sm leading-6 text-[#C9D3E1]">
            Been to {title}? Stamp it into your passport and it lights up on your map.
          </p>
          <label className="flex flex-col gap-1.5 text-xs font-bold text-[#9AAAC0]">
            First visit (optional)
            <input
              type="date"
              value={date}
              max={todayLocal()}
              onChange={(event) => setDate(event.target.value)}
              className="mw-field h-11 rounded-full px-4 text-sm font-normal"
            />
          </label>
          <button type="submit" disabled={busy} className={`${mjPrimary} h-11`}>
            <StampIcon className="size-4" strokeWidth="2.2" />
            {busy ? 'Stamping…' : 'Stamp my passport'}
          </button>
        </form>
      ) : (
        <p className="text-sm leading-6 text-[#9AAAC0]">
          This territory is not in TRIPLY’s list of countries, so it cannot be stamped.
        </p>
      )}

      {journeys.length > 0 && (
        <div className="flex flex-col gap-2">
          <p className="text-[0.66rem] font-extrabold tracking-[0.24em] text-[#9AAAC0] uppercase">
            {city !== null ? `Journeys through ${city.name}` : 'Journeys here'}
          </p>
          <ul className="flex flex-col gap-1.5">
            {journeys.map(({ trip, stops }) => (
              <li key={trip.id}>
                <button
                  type="button"
                  onClick={() => onOpenTrip(trip.id)}
                  className="mw-entry group flex w-full items-center gap-3 rounded-2xl px-3.5 py-2.5 text-left"
                >
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate text-sm font-bold text-[#F4F7FC]">{trip.name}</span>
                    <span className="truncate text-xs text-[#9AAAC0]">
                      {stops.map((stop) => stop.name).join(' · ')} · {formatTripDates(trip)}
                    </span>
                  </span>
                  <ArrowRightIcon
                    className="size-4 shrink-0 text-[#9AAAC0] transition-transform group-hover:translate-x-0.5 group-hover:text-[#FFB27A]"
                    strokeWidth="2.4"
                  />
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {stamp !== null &&
        (confirming ? (
          <div className="flex flex-col gap-2.5 rounded-2xl bg-white/[0.04] p-3.5 ring-1 ring-white/10">
            <p className="text-sm text-[#C9D3E1]">
              Remove the stamp of {title}? It leaves your passport and your map.
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void removeStamp()}
                disabled={busy}
                className="inline-flex h-10 items-center justify-center rounded-full bg-rose-500/90 px-4 text-sm font-bold text-white hover:bg-rose-500 disabled:opacity-60"
              >
                {busy ? 'Removing…' : 'Remove stamp'}
              </button>
              <button
                type="button"
                onClick={() => setConfirming(false)}
                className={mjSmallGlassButton}
              >
                Keep it
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setConfirming(true)}
            className={`${mjGlassButton} h-10 self-start px-4 text-sm`}
          >
            Remove stamp
          </button>
        ))}

      {message !== null && (
        <p role="alert" className="text-sm text-rose-300">
          {message}
        </p>
      )}
    </section>
  )
}
