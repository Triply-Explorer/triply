import { useState, type AnimationEvent, type CSSProperties, type KeyboardEvent, type MouseEvent } from 'react'
import { ArrowRightIcon } from '../../../components/icons.tsx'
import { useReducedMotion } from './midnightMotion.ts'
import type { Trip } from '../types.ts'
import { formatTripDates, today } from '../types.ts'

const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const MONTH_LABEL = new Intl.DateTimeFormat('en', { month: 'long', year: 'numeric', timeZone: 'UTC' })

type MonthTurn = { direction: 'next' | 'previous'; target: Date } | null

function monthStart(date: Date) {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1))
}

function shiftMonth(date: Date, delta: number) {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + delta, 1))
}

function dayKey(date: Date) {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`
}

function monthDays(month: Date) {
  const first = monthStart(month)
  const mondayOffset = (first.getUTCDay() + 6) % 7
  const count = 42
  const start = Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), 1 - mondayOffset)
  return Array.from({ length: count }, (_, index) => new Date(start + index * 86_400_000))
}

function colorForTrip(id: string) {
  let hash = 0
  for (const char of id) hash = (hash * 31 + char.charCodeAt(0)) | 0
  return `hsl(${91 + (Math.abs(hash) % 88)} 36% 39%)`
}

/**
 * Gold dust drifting behind the calendar sheet: fixed positions (a simple deterministic
 * scatter), so it never jumps between renders. Purely decorative.
 */
const DUST = Array.from({ length: 24 }, (_, index) => {
  const n = (index * 7919) % 997
  return {
    x: `${(n * 37) % 100}%`,
    y: `${(n * 61 + index * 13) % 100}%`,
    size: `${2 + (n % 4)}px`,
    delay: `${-((n % 90) / 10)}s`,
    duration: `${7 + (n % 6)}s`,
  }
})

/** The atmosphere behind the sheet: layered light, stars, drifting dust and a slow sweep. */
function CalendarStage() {
  return (
    <div className="tc-stage" aria-hidden="true">
      <span className="tc-stage-glow is-gold" />
      <span className="tc-stage-glow is-sage" />
      <span className="tc-stage-glow is-navy" />
      <span className="tc-stage-stars" />
      <span className="tc-stage-sweep" />
      {DUST.map((dust, index) => (
        <i
          key={index}
          className="tc-dust"
          style={
            {
              '--x': dust.x,
              '--y': dust.y,
              '--s': dust.size,
              '--d': dust.delay,
              '--t': dust.duration,
            } as CSSProperties
          }
        />
      ))}
    </div>
  )
}

function PencilCircle({ color }: { color: string }) {
  return (
    <svg className="tc-pencil-circle" viewBox="0 0 44 44" aria-hidden="true">
      <path
        className="tc-pencil-stroke"
        pathLength={1}
        d="M22.4 3.8C31.2 4 39.3 11.2 39.1 21.5c-.2 10.1-7.5 18.7-17.5 18.6C11.5 40 4.4 32.7 4.6 22.2 4.8 11.8 12.1 4.3 22.4 3.8Z"
        stroke={color}
        strokeWidth="2.1"
        strokeLinecap="round"
        fill="none"
      />
      <path
        d="M21 5.5c9.8-.6 17 6.6 16.9 16.2-.1 8.7-6.9 15.8-15.8 15.8-9.6 0-15.3-6.9-15.1-15.4.1-8.6 5.7-15.5 14-16.6Z"
        stroke={color}
        strokeWidth="0.85"
        strokeLinecap="round"
        strokeDasharray="1.1 0.8"
        opacity="0.55"
        fill="none"
      />
    </svg>
  )
}

function CalendarPaper({
  month,
  trips,
  todayKey,
  onChooseDate,
  onTurnMonth,
  interactive,
  revealing = false,
}: {
  month: Date
  trips: Trip[]
  todayKey: string
  onChooseDate: (date: string, trips: Trip[]) => void
  onTurnMonth: (direction: 'next' | 'previous') => void
  interactive: boolean
  revealing?: boolean
}) {
  const monthKey = `${month.getUTCFullYear()}-${month.getUTCMonth()}`
  const dates = monthDays(month)

  return (
    <div
      className="tc-calendar-paper"
      data-month={monthKey}
      aria-label="Calendar sheet. Click the left half for the previous month or the right half for the next month."
      onClick={(event: MouseEvent<HTMLDivElement>) => {
        if (!interactive || (event.target instanceof Element && event.target.closest('.tc-calendar-day'))) return
        const bounds = event.currentTarget.getBoundingClientRect()
        onTurnMonth(event.clientX >= bounds.left + bounds.width / 2 ? 'next' : 'previous')
      }}
      onKeyDown={(event: KeyboardEvent<HTMLDivElement>) => {
        if (!interactive || event.target !== event.currentTarget) return
        if (event.key === 'ArrowRight') {
          event.preventDefault()
          onTurnMonth('next')
        }
        if (event.key === 'ArrowLeft') {
          event.preventDefault()
          onTurnMonth('previous')
        }
      }}
      tabIndex={interactive ? 0 : -1}
      role="group"
    >
      <table className="tc-calendar-grid" aria-label={MONTH_LABEL.format(month)}>
        <thead>
          <tr>
            {DAY_NAMES.map((name) => (
              <th key={name} scope="col">{name}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {Array.from({ length: dates.length / 7 }, (_, week) => (
            <tr key={`${monthKey}-${week}`}>
              {dates.slice(week * 7, week * 7 + 7).map((date) => {
                const key = dayKey(date)
                const inMonth = date.getUTCMonth() === month.getUTCMonth()
                const dayTrips = trips.filter((trip) => trip.startDate <= key && trip.endDate >= key)
                const colors = [...new Set(dayTrips.map((trip) => colorForTrip(trip.id)))]
                const marked = dayTrips.length > 0
                const label = marked
                  ? `${MONTH_LABEL.format(date)} ${date.getUTCDate()}: ${dayTrips.map((trip) => trip.name).join(', ')}`
                  : `${MONTH_LABEL.format(date)} ${date.getUTCDate()}${key === todayKey ? ', today' : ''}`
                return (
                  <td key={key}>
                    {marked ? (
                      <button
                        type="button"
                        className={`tc-calendar-day tc-calendar-marked${inMonth ? '' : ' is-adjacent'}${key === todayKey ? ' is-today' : ''}${revealing ? ' is-revealing' : ''}`}
                        aria-label={label}
                        title={dayTrips.map((trip) => trip.name).join(' · ')}
                        disabled={!interactive}
                        style={{
                          '--pencil-tilt': `${((date.getUTCDate() * 7) % 11) - 5}deg`,
                          '--trip-glow-delay': `${-((date.getUTCDate() % 6) * 0.42)}s`,
                          '--trip-reveal-delay': `${(date.getUTCDate() % 5) * 75}ms`,
                          '--trip-bounce-delay': `${(date.getUTCDate() % 6) * 145}ms`,
                        } as CSSProperties}
                        onClick={() => onChooseDate(key, dayTrips)}
                      >
                        <span className="tc-calendar-number">{date.getUTCDate()}</span>
                        <PencilCircle color={colors[0] ?? '#78a96c'} />
                        {key === todayKey && <span className="tc-today-dot" aria-hidden="true" />}
                        {colors.length > 1 && (
                          <span className="tc-date-dots" aria-hidden="true">
                            {colors.slice(0, 3).map((color) => <i key={color} style={{ backgroundColor: color }} />)}
                            {colors.length > 3 && <b>+{colors.length - 3}</b>}
                          </span>
                        )}
                      </button>
                    ) : (
                      <span className={`tc-calendar-day${inMonth ? '' : ' is-adjacent'}${key === todayKey ? ' is-today' : ''}`}>
                        <span className="tc-calendar-number">{date.getUTCDate()}</span>
                        {key === todayKey && <span className="tc-today-dot" aria-hidden="true" />}
                      </span>
                    )}
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <span className="tc-calendar-turn-zone is-left" aria-hidden="true" />
      <span className="tc-calendar-turn-zone is-right" aria-hidden="true" />
      <span className="tc-calendar-curl is-left" aria-hidden="true" />
      <span className="tc-calendar-curl is-right" aria-hidden="true" />
    </div>
  )
}

export function TripCalendar({ trips, onOpenTrip }: { trips: Trip[]; onOpenTrip: (tripId: string) => void }) {
  const reducedMotion = useReducedMotion()
  const [month, setMonth] = useState(() => monthStart(new Date()))
  const [turn, setTurn] = useState<MonthTurn>(null)
  const [selected, setSelected] = useState<{ date: string; trips: Trip[] } | null>(null)
  const todayKey = today()

  // Reduced motion switched on halfway through a page turn: land on the target month at once.
  // Adjusted during render rather than in an effect, so no frame shows the stale month.
  if (reducedMotion && turn !== null) {
    setMonth(turn.target)
    setTurn(null)
  }

  function changeMonth(direction: 'next' | 'previous') {
    if (turn !== null) return
    setSelected(null)
    const target = shiftMonth(month, direction === 'next' ? 1 : -1)
    if (reducedMotion) setMonth(target)
    else setTurn({ direction, target })
  }

  function chooseDate(date: string, dateTrips: Trip[]) {
    if (dateTrips.length === 1) {
      onOpenTrip(dateTrips[0].id)
      return
    }
    setSelected({ date, trips: dateTrips })
  }

  function finishTurn(event: AnimationEvent<HTMLDivElement>) {
    if (event.target !== event.currentTarget || turn === null) return
    setMonth(turn.target)
    setTurn(null)
  }

  return (
    <section className="tc-calendar-section" aria-labelledby="trip-calendar-title">
      <CalendarStage />
      <h2 id="trip-calendar-title" className="sr-only">Trip calendar</h2>
      <header className="tc-calendar-heading">
        <div className="tc-calendar-controls" aria-label="Calendar month">
          <p aria-live="polite" aria-atomic="true">{MONTH_LABEL.format(month)}</p>
        </div>
      </header>

      <div className="tc-calendar-frame" data-turn={turn?.direction}>
        <span className="tc-frame-gilt" aria-hidden="true" />
        {turn !== null && (
          <div className={`tc-calendar-page tc-calendar-incoming is-${turn.direction}`} aria-hidden="true">
            <CalendarPaper month={turn.target} trips={trips} todayKey={todayKey} onChooseDate={() => undefined} onTurnMonth={() => undefined} interactive={false} revealing />
          </div>
        )}
        <div
          key={dayKey(month)}
          className={`tc-calendar-page tc-calendar-current${turn === null ? '' : ` is-turning-${turn.direction}`}`}
          onAnimationEnd={finishTurn}
        >
          <CalendarPaper month={month} trips={trips} todayKey={todayKey} onChooseDate={chooseDate} onTurnMonth={changeMonth} interactive={turn === null} />
        </div>
      </div>

      {selected !== null && selected.trips.length > 1 && (
        <div className="tc-calendar-selection" role="region" aria-live="polite" aria-label={`Trips on ${selected.date}`}>
          <div className="tc-selection-heading">
            <p>{selected.trips.length} journeys share {new Intl.DateTimeFormat('en', { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(`${selected.date}T00:00:00Z`))}</p>
            <button type="button" onClick={() => setSelected(null)} aria-label="Close trip choices">×</button>
          </div>
          <div className="tc-selection-list">
            {selected.trips.map((trip) => (
              <button key={trip.id} type="button" onClick={() => onOpenTrip(trip.id)}>
                <i aria-hidden="true" style={{ backgroundColor: colorForTrip(trip.id) }} />
                <span><strong>{trip.name}</strong><small>{formatTripDates(trip)}</small></span>
                <ArrowRightIcon className="size-4" />
              </button>
            ))}
          </div>
        </div>
      )}
    </section>
  )
}
