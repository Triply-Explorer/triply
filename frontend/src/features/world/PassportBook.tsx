import { type ReactNode, useState } from 'react'
import { CloseIcon, StampIcon } from '../../components/icons.tsx'
import { describeApiError } from '../../lib/api/errorMessages.ts'
import type { CountryOption } from '../destinations/types.ts'
import { Stamp } from '../passport/Stamp.tsx'
import { usePassport } from '../passport/passportContext.ts'
import { mjGlassButton } from '../trips/pages/midnightUi.tsx'

const todayLocal = () => {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

/**
 * The passport of My World: the stamps on a cream page (GET /passport), a stamp picks its
 * country on the map, and a small form adds one (POST /passport/stamps). Same data and
 * actions as before, on the dark surface.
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
        No stamps yet. Add the countries you have been to below, or press “Stamp my passport” on a
        destination: they light up on your map.
      </p>
    )
  } else {
    page = (
      <ul className="grid grid-cols-3 gap-x-1 gap-y-4 p-5 sm:grid-cols-4 sm:p-6 lg:grid-cols-3 xl:grid-cols-4">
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
                  {stamp.firstVisitedOn !== null ? `, first visited ${stamp.firstVisitedOn}` : ''}:
                  show on the map
                </span>
              </button>
              <button
                type="button"
                onClick={() => void removeStamp(stamp.countryCode)}
                disabled={passport.pending.has(stamp.countryCode)}
                className="absolute -top-1 right-0 flex size-6 items-center justify-center rounded-full bg-white text-[#6b5a40] opacity-0 shadow ring-1 ring-black/10 transition-opacity group-hover:opacity-100 hover:text-rose-700 focus:opacity-100"
              >
                <CloseIcon className="size-3.5" />
                <span className="sr-only">Remove the stamp of {stamp.country}</span>
              </button>
            </li>
          )
        })}
      </ul>
    )
  }

  return (
    <section aria-labelledby="world-passport-title" className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
        <div className="flex flex-col gap-2">
          <p className="text-[0.7rem] font-extrabold tracking-[0.3em] text-[#9AAAC0] uppercase">
            Passport
          </p>
          <h2
            id="world-passport-title"
            className="mt-display text-[clamp(1.9rem,3.4vw,2.6rem)] leading-none font-medium text-[#F4F7FC]"
          >
            Your <span className="mt-italic text-[#FFB27A]">stamps</span>
          </h2>
        </div>
        {data !== null && data.stamps.length > 0 && (
          <p className="text-sm text-[#9AAAC0]">Pick a stamp to open its page on the map</p>
        )}
      </div>

      <div className="mw-paper relative overflow-hidden rounded-[1.5rem]">{page}</div>

      <form
        onSubmit={(event) => {
          event.preventDefault()
          void addStamp()
        }}
        className="flex flex-col gap-2 sm:flex-row"
      >
        <label className="sr-only" htmlFor="world-passport-country">
          Country
        </label>
        <select
          id="world-passport-country"
          value={code}
          onChange={(event) => setCode(event.target.value)}
          className="mw-field h-12 min-w-0 flex-1 rounded-full px-4 text-sm"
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
          className="mw-field h-12 rounded-full px-4 text-sm sm:w-[11rem]"
        />
        <button
          type="submit"
          disabled={code === '' || busy}
          className={`${mjGlassButton} shrink-0`}
        >
          <StampIcon className="size-4" strokeWidth="2.2" />
          Stamp it
        </button>
      </form>
      {message !== null && (
        <p role="alert" className="text-sm text-rose-300">
          {message}
        </p>
      )}
    </section>
  )
}
