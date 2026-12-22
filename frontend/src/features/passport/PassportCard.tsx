import { type ReactNode, useState } from 'react'
import { CloseIcon, PassportIcon, StampIcon } from '../../components/icons.tsx'
import { describeApiError } from '../../lib/api/errorMessages.ts'
import { useAuth } from '../auth/authContext.ts'
import type { CountryOption } from '../destinations/types.ts'
import { Stamp } from './Stamp.tsx'
import { usePassport } from './passportContext.ts'

const todayLocal = () => {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

/** The digital passport: statistics, the stamps, and a small form to add one. */
export function PassportCard({ countries }: { countries: CountryOption[] }) {
  const { status, openDialog } = useAuth()
  const passport = usePassport()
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
    } catch {
      setMessage('The stamp did not work. Please try again.')
    }
  }

  async function removeStamp(countryCode: string) {
    setMessage(null)
    try {
      await passport.remove(countryCode)
    } catch {
      setMessage('That did not work. Please try again.')
    }
  }

  let body: ReactNode
  if (status === 'signed-out') {
    body = (
      <div className="flex flex-col items-start gap-3 rounded-2xl bg-sky-light/70 p-4">
        <p className="text-sm leading-6 text-ink-muted">
          Sign in to collect a stamp for every country you visit and paint them on your globe.
        </p>
        <button
          type="button"
          onClick={() => openDialog('sign-in', 'Sign in to open your travel passport.')}
          className="h-10 rounded-full bg-accent px-5 text-sm font-bold text-white hover:bg-accent-strong"
        >
          Sign in
        </button>
      </div>
    )
  } else if (passport.error !== null && data === null) {
    body = (
      <div role="alert" className="flex flex-col items-start gap-3 rounded-2xl bg-rose-50 p-4">
        <p className="text-sm text-rose-900">{describeApiError(passport.error).description}</p>
        <button
          type="button"
          onClick={passport.retry}
          className="h-10 rounded-full bg-accent px-5 text-sm font-bold text-white hover:bg-accent-strong"
        >
          Try again
        </button>
      </div>
    )
  } else if (data === null) {
    body = (
      <div aria-hidden="true" className="h-40 rounded-2xl bg-sky-light motion-safe:animate-pulse" />
    )
  } else {
    const { stats } = data
    body = (
      <div className="flex flex-col gap-3">
        <div className="rounded-2xl bg-gradient-to-br from-[#0b2a57] to-midnight p-3.5 text-white">
          <p className="text-sm">
            <span className="text-2xl font-extrabold">{stats.countries}</span>{' '}
            {stats.countries === 1 ? 'country' : 'countries'} ·{' '}
            <span className="text-2xl font-extrabold">{stats.continents}</span>{' '}
            {stats.continents === 1 ? 'continent' : 'continents'}
          </p>
          <div
            role="meter"
            aria-label="Share of the world visited"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={stats.percentOfWorld}
            className="mt-2 h-2 overflow-hidden rounded-full bg-white/20"
          >
            <div
              className="h-full rounded-full bg-[#ffc53d]"
              style={{
                width: `${Math.min(100, Math.max(stats.countries > 0 ? 2 : 0, stats.percentOfWorld))}%`,
              }}
            />
          </div>
          <p className="mt-1.5 text-xs text-white/80">
            {stats.percentOfWorld}% of the world's {stats.totalCountries} countries and territories
            · painted gold on your globe
          </p>
        </div>

        {data.stamps.length === 0 ? (
          <p className="rounded-2xl bg-sky-light/70 p-3 text-sm leading-6 text-ink-muted">
            No stamps yet. Add the countries you have been to, or press “Stamp my passport” on a
            destination.
          </p>
        ) : (
          <ul className="grid grid-cols-3 gap-x-1 gap-y-3 rounded-2xl bg-[#fffaf0] p-3 ring-1 ring-[#e9dcc0]">
            {data.stamps.map((stamp) => (
              <li key={stamp.countryCode} className="group relative flex justify-center">
                <Stamp stamp={stamp} size="sm" />
                <span className="sr-only">
                  {stamp.country}
                  {stamp.firstVisitedOn !== null ? `, first visited ${stamp.firstVisitedOn}` : ''}
                </span>
                <button
                  type="button"
                  onClick={() => void removeStamp(stamp.countryCode)}
                  disabled={passport.pending.has(stamp.countryCode)}
                  className="absolute -top-1 right-0 flex size-6 items-center justify-center rounded-full bg-surface text-ink-muted opacity-0 shadow ring-1 ring-ink/10 transition-opacity group-hover:opacity-100 hover:text-rose-700 focus:opacity-100"
                >
                  <CloseIcon className="size-3.5" />
                  <span className="sr-only">Remove the stamp of {stamp.country}</span>
                </button>
              </li>
            ))}
          </ul>
        )}

        <form
          onSubmit={(event) => {
            event.preventDefault()
            void addStamp()
          }}
          className="flex flex-col gap-2"
        >
          <div className="flex gap-2">
            <label className="sr-only" htmlFor="passport-country">
              Country
            </label>
            <select
              id="passport-country"
              value={code}
              onChange={(event) => setCode(event.target.value)}
              className="h-10 min-w-0 flex-1 rounded-xl bg-surface px-2 text-sm text-navy ring-1 ring-ink/15"
            >
              <option value="">Add a country…</option>
              {choices.map((option) => (
                <option key={option.code} value={option.code}>
                  {option.name}
                </option>
              ))}
            </select>
            <label className="sr-only" htmlFor="passport-date">
              First visit (optional)
            </label>
            <input
              id="passport-date"
              type="date"
              value={date}
              max={todayLocal()}
              onChange={(event) => setDate(event.target.value)}
              className="h-10 w-[8.6rem] rounded-xl bg-surface px-2 text-sm text-navy ring-1 ring-ink/15"
            />
          </div>
          <button
            type="submit"
            disabled={code === '' || busy}
            className="flex h-10 items-center justify-center gap-2 rounded-full bg-accent text-sm font-bold text-white hover:bg-accent-strong disabled:opacity-50"
          >
            <StampIcon className="size-4" strokeWidth="2.2" />
            Stamp it
          </button>
        </form>
        {message !== null && (
          <p role="alert" className="text-sm text-rose-900">
            {message}
          </p>
        )}
      </div>
    )
  }

  return (
    <section
      id="dashboard-passport"
      aria-labelledby="dashboard-passport-title"
      className="rounded-[1.6rem] bg-surface p-4 shadow-card ring-1 ring-ink/8 sm:p-5"
    >
      <div className="mb-3 flex items-center gap-3">
        <span className="text-brand">
          <PassportIcon className="size-6" />
        </span>
        <h2 id="dashboard-passport-title" className="flex-1 text-xl font-extrabold text-navy">
          Passport
        </h2>
      </div>
      {body}
    </section>
  )
}
