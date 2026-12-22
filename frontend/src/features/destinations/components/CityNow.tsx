import { type ComponentType, useEffect, useState } from 'react'
import { GlobeIcon } from '../../../components/icons.tsx'
import { useAuth } from '../../auth/authContext.ts'
import { useCountryGuide, useLocalTime, useRate } from '../cityNow.ts'
import { type Attribution, useForecast, type WeatherCondition } from '../media.ts'
import { CountryGuideDialog } from './CountryGuideDialog.tsx'

const CONDITION_ICON: Record<WeatherCondition, string> = {
  clear: '☀️',
  partly_cloudy: '⛅',
  cloudy: '☁️',
  fog: '🌫️',
  drizzle: '🌦️',
  rain: '🌧️',
  snow: '❄️',
  thunderstorm: '⛈️',
  unknown: '🌡️',
}
const NIGHT_CLEAR = '🌙'

const TIME = new Intl.DateTimeFormat('en-GB', {
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'UTC',
})
const WEEKDAY = new Intl.DateTimeFormat('en-GB', { weekday: 'long', timeZone: 'UTC' })
const SHORT_DAY = new Intl.DateTimeFormat('en-GB', { weekday: 'short', timeZone: 'UTC' })
const RATE = new Intl.NumberFormat('en-US', { maximumSignificantDigits: 4 })

/** The current minute, refreshed every 20 s so the clock never lags by a whole minute. */
function useNow(): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 20_000)
    return () => window.clearInterval(id)
  }, [])
  return now
}

function hoursApart(offsetMinutes: number): string {
  const mine = -new Date().getTimezoneOffset()
  const diff = (offsetMinutes - mine) / 60
  if (diff === 0) return 'same time as you'
  const amount = Math.abs(diff)
  return `${amount} h ${diff > 0 ? 'ahead of' : 'behind'} you`
}

const tile = 'flex min-w-0 flex-col gap-0.5 rounded-xl bg-surface/80 px-3 py-2.5 ring-1 ring-ink/5'
const label = 'text-[0.7rem] font-semibold tracking-wide text-ink-muted uppercase'

/**
 * "Right now in …": local time, today's weather with the next days, and what the user's money
 * is worth there. Each tile hides itself when its data cannot be loaded; the button under
 * them opens the country guide.
 */
export function CityNow({
  destinationId,
  cityName,
  countryCode,
  Credits,
}: {
  destinationId: string
  cityName: string
  countryCode: string | null
  Credits: ComponentType<{ items: Attribution[] }>
}) {
  const { user } = useAuth()
  const now = useNow()
  const time = useLocalTime(destinationId)
  const weather = useForecast(destinationId)
  const country = useCountryGuide(countryCode)
  const [guideOpen, setGuideOpen] = useState(false)

  const local = country.data?.currency?.code ?? null
  const preferred = user?.preferredCurrency ?? 'EUR'
  const base =
    local === null ? null : local !== preferred ? preferred : local === 'USD' ? 'EUR' : 'USD'
  const rate = useRate(base, local)

  const clock = time.data
  const localNow = clock === null ? null : new Date(now + clock.utcOffsetMinutes * 60_000)
  const current = weather.data?.current ?? null
  const nextDays = weather.data?.days.slice(1, 4) ?? []
  const icon = (condition: WeatherCondition, isDay = true) =>
    condition === 'clear' && !isDay ? NIGHT_CLEAR : CONDITION_ICON[condition]

  const anything =
    nextDays.length > 0 ||
    localNow !== null ||
    current !== null ||
    (rate.data !== null && base !== null)
  const requests = [time, weather, country, rate]
  const loading = requests.some((request) => request.isLoading)
  const failed = requests.filter((request) => request.error !== null)
  if (weather.data !== null && current === null && nextDays.length === 0) failed.push(weather)

  return (
    <section aria-labelledby={`${destinationId}-now-title`} className="flex flex-col gap-2">
      <h3
        id={`${destinationId}-now-title`}
        className="text-sm font-extrabold tracking-wide text-navy uppercase"
      >
        Right now in {cityName}
      </h3>

      {!anything && loading && (
        <div aria-hidden="true" className="grid grid-cols-2 gap-2 motion-safe:animate-pulse">
          <div className="h-16 rounded-xl bg-ink/10" />
          <div className="h-16 rounded-xl bg-ink/10" />
        </div>
      )}

      {anything && (
        <div className="grid grid-cols-2 gap-2">
          {localNow !== null && clock !== null && (
            <div className={tile}>
              <span className={label}>Local time</span>
              <span className="text-xl font-extrabold text-navy tabular-nums">
                {TIME.format(localNow)}
              </span>
              <span className="truncate text-xs text-ink-muted">
                {WEEKDAY.format(localNow)} · {hoursApart(clock.utcOffsetMinutes)}
              </span>
            </div>
          )}

          {current !== null && (
            <div className={tile}>
              <span className={label}>Weather</span>
              <span className="flex items-center gap-1.5 text-xl font-extrabold text-navy">
                <span aria-hidden="true">{icon(current.condition, current.isDay)}</span>
                {Math.round(current.temperature)}°C
              </span>
              <span className="truncate text-xs text-ink-muted" title={current.description}>
                {current.description} · feels {Math.round(current.apparentTemperature)}°
              </span>
            </div>
          )}

          {nextDays.length > 0 && (
            <ul
              aria-label="Next days"
              className="col-span-2 grid grid-cols-3 gap-2 text-center text-xs text-navy"
            >
              {nextDays.map((day) => (
                <li
                  key={day.date}
                  className="rounded-xl bg-surface/60 px-2 py-1.5 ring-1 ring-ink/5"
                >
                  <span className="block font-bold">
                    {SHORT_DAY.format(new Date(`${day.date}T00:00:00Z`))}
                  </span>
                  <span aria-hidden="true" className="text-base">
                    {icon(day.condition)}
                  </span>
                  <span className="sr-only">{day.description}, </span>
                  <span className="block tabular-nums">
                    {Math.round(day.temperatureMax)}° / {Math.round(day.temperatureMin)}°
                  </span>
                </li>
              ))}
            </ul>
          )}

          {rate.data !== null && base !== null && local !== null && (
            <div className={`${tile} col-span-2`}>
              <span className={label}>Money</span>
              <span className="text-base font-extrabold text-navy tabular-nums">
                1 {base} = {RATE.format(rate.data)} {local}
              </span>
              <span className="truncate text-xs text-ink-muted">
                {country.data?.currency?.name ?? local} · reference rate, Frankfurter
              </span>
            </div>
          )}
        </div>
      )}

      {weather.data && <Credits items={weather.data.attribution} />}
      {failed.length > 0 && (
        <p role="status" className="text-xs text-ink-muted">
          Some live details are unavailable.{' '}
          <button
            type="button"
            className="font-bold text-navy underline"
            onClick={() => failed.forEach((request) => request.retry())}
          >
            Try again
          </button>
        </p>
      )}
      {countryCode !== null && country.data !== null && (
        <button
          type="button"
          onClick={() => setGuideOpen(true)}
          className="flex h-10 items-center justify-center gap-2 rounded-full bg-sky-light text-sm font-bold text-navy ring-1 ring-sky-deep/40 hover:bg-sky"
        >
          <GlobeIcon className="size-4" />
          {country.data.flagEmoji !== null && (
            <span aria-hidden="true">{country.data.flagEmoji}</span>
          )}
          About {country.data.name}
        </button>
      )}
      {guideOpen && country.data !== null && (
        <CountryGuideDialog guide={country.data} onClose={() => setGuideOpen(false)} />
      )}
    </section>
  )
}
