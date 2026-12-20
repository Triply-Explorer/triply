import { useEffect, useState } from 'react'
import { parseDay, tripDays } from '../tripInsights.ts'
import { type Trip, tripStatus } from '../types.ts'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const DAY_MS = 86_400_000

/** The current time, moved on every `everyMs` (a countdown in minutes needs no more). */
function useNow(everyMs: number): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), everyMs)
    return () => window.clearInterval(timer)
  }, [everyMs])
  return now
}

/** "Thu 6 May", with the year when it is not this one. */
const readable = (date: Date) =>
  `${WEEKDAYS[date.getDay()] ?? ''} ${date.getDate()} ${MONTHS[date.getMonth()] ?? ''}${
    date.getFullYear() === new Date().getFullYear() ? '' : ` ${date.getFullYear()}`
  }`

function Cell({ value, label }: { value: number; label: string }) {
  return (
    <div className="flex flex-col items-center gap-1">
      <span className="mt-display text-[2.3rem] leading-none font-light text-white tabular-nums sm:text-[2.6rem]">
        {String(value).padStart(2, '0')}
      </span>
      <span className="text-[0.6rem] font-extrabold tracking-[0.22em] text-white/60 uppercase">
        {label}
      </span>
    </div>
  )
}

/**
 * Next departure: a countdown to the start of the trip (its start date, from 00:00 local
 * time: trips have dates, not hours). Once it has begun, the trip's day instead. Shown only
 * for a trip that is upcoming or on the road.
 */
export function NextDeparture({ trip, className = '' }: { trip: Trip; className?: string }) {
  const now = useNow(30_000)
  const status = tripStatus(trip)
  if (status === 'completed') return null
  const start = parseDay(trip.startDate)
  const end = parseDay(trip.endDate)
  const first = trip.destinations[0]

  if (status === 'ongoing') {
    const total = tripDays(trip)
    const day = Math.min(total, Math.floor((now - start.getTime()) / DAY_MS) + 1)
    return (
      <aside
        aria-label="Trip in progress"
        className={`mt-departure flex flex-col gap-3 rounded-[1.5rem] p-5 ${className}`}
      >
        <p className="flex items-center gap-2 text-[0.66rem] font-extrabold tracking-[0.26em] text-[#FFB27A] uppercase">
          <span aria-hidden="true" className="mt-live size-2 rounded-full bg-[#F47721]" />
          On the road
        </p>
        <p className="mt-display text-[2.2rem] leading-none text-white">
          Day {day} <span className="text-[1.2rem] text-white/60">of {total}</span>
        </p>
        <span aria-hidden="true" className="h-1 overflow-hidden rounded-full bg-white/10">
          <span
            className="block h-full origin-left rounded-full bg-gradient-to-r from-[#F47721] to-[#FFB27A]"
            style={{ transform: `scaleX(${day / total})` }}
          />
        </span>
        <p className="text-xs font-semibold text-white/70">
          {day === total ? 'Last day today' : `Until ${readable(end)}`}
        </p>
      </aside>
    )
  }

  const left = Math.max(0, start.getTime() - now)
  const days = Math.floor(left / DAY_MS)
  const hours = Math.floor((left % DAY_MS) / 3_600_000)
  const minutes = Math.floor((left % 3_600_000) / 60_000)
  return (
    <aside
      aria-label={`Next departure: ${days} days, ${hours} hours and ${minutes} minutes to ${trip.name}`}
      className={`mt-departure flex flex-col gap-4 rounded-[1.5rem] p-5 ${className}`}
    >
      <p className="flex items-center gap-2 text-[0.66rem] font-extrabold tracking-[0.26em] text-[#FFB27A] uppercase">
        <span aria-hidden="true" className="h-px w-5 bg-[#FFB27A]/80" />
        Next departure
      </p>
      <div aria-hidden="true" className="flex items-start justify-between gap-2">
        <Cell value={days} label={days === 1 ? 'Day' : 'Days'} />
        <span className="mt-display pt-1 text-2xl text-white/30">:</span>
        <Cell value={hours} label={hours === 1 ? 'Hour' : 'Hours'} />
        <span className="mt-display pt-1 text-2xl text-white/30">:</span>
        <Cell value={minutes} label="Min" />
      </div>
      <p className="text-xs font-semibold text-white/75">
        {readable(start)}
        {first !== undefined ? ` · ${first.name}, ${first.country}` : ''}
      </p>
    </aside>
  )
}
