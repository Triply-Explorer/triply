import { type ReactNode, useState } from 'react'
import { CloseIcon, StampIcon } from '../../components/icons.tsx'
import { describeApiError } from '../../lib/api/errorMessages.ts'
import { useAuth } from '../auth/authContext.ts'
import type { CountryOption } from '../destinations/types.ts'
import { Stamp } from '../passport/Stamp.tsx'
import { usePassport } from '../passport/passportContext.ts'

const todayLocal = () => {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

/**
 * The heart of My World: an open passport. The left page is the holder's page (name, the
 * figures, adding a stamp by hand); the right page holds the stamps (GET /users/me/passport),
 * those added by hand and those of finished trips. A stamp picks its country on the map below.
 */
export function PassportBook({
  countries,
  selected,
  onSelect,
}: {
  countries: CountryOption[]
  selected: string | null
  onSelect: (code: string | null) => void
}) {
  const passport = usePassport()
  const { user } = useAuth()
  const [code, setCode] = useState('')
  const [date, setDate] = useState('')
  const [message, setMessage] = useState<string | null>(null)
  const data = passport.passport
  const stamped = new Set((data?.stamps ?? []).map((stamp) => stamp.countryCode))
  const choices = countries.filter((option) => !stamped.has(option.code))
  const busy = code !== '' && passport.pending.has(code)

  async function addStamp() {
    const option = countries.find((item) => item.code === code)
    if (option === undefined) return
    setMessage(null)
    try {
      await passport.stamp(option.code, option.name, date === '' ? undefined : date)
      setCode('')
      setDate('')
      onSelect(option.code)
    } catch {
      setMessage('The stamp did not work. Please try again.')
    }
  }

  async function removeStamp(countryCode: string) {
    setMessage(null)
    try {
      await passport.remove(countryCode)
      if (selected === countryCode) onSelect(null)
    } catch {
      setMessage('That did not work. Please try again.')
    }
  }

  let page: ReactNode
  if (passport.error !== null && data === null) {
    page = (
      <div role="alert" className="flex flex-col items-start gap-3 p-6">
        <p className="text-sm text-[#7a2b12]">{describeApiError(passport.error).description}</p>
        <button
          type="button"
          onClick={passport.retry}
          className="h-10 rounded-full bg-[#1a2236] px-5 text-sm font-bold text-white"
        >
          Try again
        </button>
      </div>
    )
  } else if (data === null) {
    page = <div aria-hidden="true" className="h-56 motion-safe:animate-pulse" />
  } else if (data.stamps.length === 0) {
    page = (
      <p className="mw-paper-ink p-7 text-[0.95rem] leading-7">
        No stamps yet. Add a country you have been to on the left, or finish a trip: its countries
        are stamped by themselves and light up on your map.
      </p>
    )
  } else {
    page = (
      <ul className="grid grid-cols-3 gap-x-1 gap-y-4 p-5 sm:grid-cols-4 sm:p-6 lg:grid-cols-4">
        {data.stamps.map((stamp) => {
          const active = selected === stamp.countryCode
          return (
            <li key={stamp.countryCode} className="group relative flex justify-center">
              <button
                type="button"
                aria-pressed={active}
                onClick={() => onSelect(active ? null : stamp.countryCode)}
                className={`mw-stamp rounded-full ${active ? 'mw-stamp-on' : ''}`}
              >
                <Stamp stamp={stamp} size="sm" />
                <span className="sr-only">
                  {stamp.country}
                  {stamp.firstVisitedOn !== null ? `, first visited ${stamp.firstVisitedOn}` : ''}
                  {stamp.source === 'TRIP' ? ', from a finished trip' : ''}: show on the map
                </span>
              </button>
              {stamp.source === 'TRIP' ? (
                <span
                  title="Stamped by a finished trip"
                  className="absolute -top-1 right-0 rounded-full bg-[#1a2236] px-1.5 py-0.5 text-[0.55rem] font-extrabold tracking-[0.12em] text-[#FFD2AD] uppercase shadow"
                >
                  Trip
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => void removeStamp(stamp.countryCode)}
                  disabled={passport.pending.has(stamp.countryCode)}
                  className="absolute -top-1 right-0 flex size-6 items-center justify-center rounded-full bg-surface text-[#6b5a40] opacity-0 shadow ring-1 ring-black/10 transition-opacity group-hover:opacity-100 hover:text-rose-700 focus:opacity-100"
                >
                  <CloseIcon className="size-3.5" />
                  <span className="sr-only">Remove the stamp of {stamp.country}</span>
                </button>
              )}
            </li>
          )
        })}
      </ul>
    )
  }

  const stats = data?.stats ?? null

  return (
    <section aria-labelledby="world-passport-title" className="flex flex-col gap-5">
      <div className="mw-book grid grid-cols-1 overflow-hidden rounded-[1.75rem] lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)]">
        {/* Left page: the holder's page. */}
        <div className="mw-paper mw-page-left relative flex min-w-0 flex-col gap-6 p-6 sm:p-8">
          <div className="flex items-start justify-between gap-4">
            <div className="flex flex-col gap-1">
              <p className="mw-paper-ink text-[0.62rem] font-extrabold tracking-[0.32em] uppercase opacity-70">
                Passport · Passeport · Pasaport
              </p>
              <h2
                id="world-passport-title"
                className="mt-display text-[clamp(1.9rem,3.2vw,2.5rem)] leading-none font-medium text-[#2b2114]"
              >
                Your <span className="mt-italic text-[#b4541b]">passport</span>
              </h2>
            </div>
            <span
              aria-hidden="true"
              className="mt-display rounded-md border border-[#5b4a31]/30 px-2 py-1 text-xs tracking-[0.2em] text-[#5b4a31]"
            >
              TRIPLY
            </span>
          </div>

          <dl className="mw-paper-ink grid grid-cols-2 gap-x-6 gap-y-3 text-sm">
            <div className="col-span-2 flex flex-col">
              <dt className="text-[0.6rem] font-extrabold tracking-[0.24em] uppercase opacity-60">
                Holder
              </dt>
              <dd className="mt-display text-xl text-[#2b2114]">{user?.displayName ?? '—'}</dd>
            </div>
            <div className="flex flex-col">
              <dt className="text-[0.6rem] font-extrabold tracking-[0.24em] uppercase opacity-60">
                Countries
              </dt>
              <dd className="mt-display text-3xl text-[#2b2114] tabular-nums">
                {stats?.countries ?? 0}
                <span className="ml-1 text-sm opacity-60">/ {stats?.totalCountries ?? 0}</span>
              </dd>
            </div>
            <div className="flex flex-col">
              <dt className="text-[0.6rem] font-extrabold tracking-[0.24em] uppercase opacity-60">
                Continents
              </dt>
              <dd className="mt-display text-3xl text-[#2b2114] tabular-nums">
                {stats?.continents ?? 0}
                <span className="ml-1 text-sm opacity-60">/ 7</span>
              </dd>
            </div>
            <div className="col-span-2 flex flex-col gap-1.5">
              <dt className="text-[0.6rem] font-extrabold tracking-[0.24em] uppercase opacity-60">
                Of the world
              </dt>
              <dd className="flex items-center gap-3">
                <span
                  aria-hidden="true"
                  className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#5b4a31]/15"
                >
                  <span
                    className="block h-full origin-left rounded-full bg-[#b4541b]"
                    style={{
                      transform: `scaleX(${Math.min(1, (stats?.percentOfWorld ?? 0) / 100)})`,
                    }}
                  />
                </span>
                <span className="font-bold tabular-nums">{stats?.percentOfWorld ?? 0}%</span>
              </dd>
            </div>
          </dl>

          <div className="mt-auto flex flex-col gap-2">
            <p className="mw-paper-ink text-xs font-semibold opacity-70">
              Been somewhere without a trip in TRIPLY? Stamp it by hand.
            </p>
            <form
              onSubmit={(event) => {
                event.preventDefault()
                void addStamp()
              }}
              className="flex flex-col gap-2"
            >
              <label className="sr-only" htmlFor="world-passport-country">
                Country
              </label>
              <select
                id="world-passport-country"
                value={code}
                onChange={(event) => setCode(event.target.value)}
                className="mw-field-paper h-11 w-full min-w-0 rounded-full px-4 text-sm"
              >
                <option value="">Add a country…</option>
                {choices.map((option) => (
                  <option key={option.code} value={option.code}>
                    {option.name}
                  </option>
                ))}
              </select>
              <label className="sr-only" htmlFor="world-passport-date">
                First visit (optional)
              </label>
              <input
                id="world-passport-date"
                type="date"
                value={date}
                max={todayLocal()}
                onChange={(event) => setDate(event.target.value)}
                className="mw-field-paper h-11 rounded-full px-4 text-sm"
              />
              <button
                type="submit"
                disabled={code === '' || busy}
                className="inline-flex h-11 items-center justify-center gap-2 rounded-full bg-[#1a2236] px-5 text-sm font-bold text-white disabled:opacity-50"
              >
                <StampIcon className="size-4" strokeWidth="2.2" />
                Stamp it
              </button>
            </form>
            {message !== null && (
              <p role="alert" className="text-sm text-[#9b2c12]">
                {message}
              </p>
            )}
          </div>
        </div>

        {/* Right page: the stamps. */}
        <div className="mw-paper mw-page-right relative flex min-w-0 flex-col">
          <div className="flex items-center justify-between gap-3 px-6 pt-5 sm:px-7">
            <p className="mw-paper-ink text-[0.62rem] font-extrabold tracking-[0.28em] uppercase opacity-70">
              Visas · Stamps
            </p>
            {data !== null && data.stamps.length > 0 && (
              <p className="mw-paper-ink text-xs opacity-70">Pick a stamp to see it on the map</p>
            )}
          </div>
          {page}
        </div>
      </div>
    </section>
  )
}
