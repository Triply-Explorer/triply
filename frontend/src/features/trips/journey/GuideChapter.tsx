import { useState } from 'react'
import { PassportIcon, StampIcon } from '../../../components/icons.tsx'
import { CountryFlag } from '../../countries/CountryFlag.tsx'
import { formatDistance } from '../../destinations/distance.ts'
import { usePassport } from '../../passport/passportContext.ts'
import { tripReport } from '../tripInsights.ts'
import { type Trip, tripStatus } from '../types.ts'
import { useCountUp, useInView } from '../pages/midnightMotion.ts'
import { Reveal } from '../pages/midnightUi.tsx'
import { chapterDomId, plural } from './journey.ts'
import { ChapterHeader, JourneyEmpty } from './journeyUi.tsx'

function Figure({
  value,
  label,
  format,
}: {
  value: number
  label: string
  format?: (n: number) => string
}) {
  const [ref, inView] = useInView<HTMLDivElement>()
  const shown = useCountUp(value, inView, 1300)
  return (
    <div ref={ref} className="flex flex-col gap-2 border-t border-white/10 pt-5">
      <dd className="jr-display order-1 text-[clamp(2.6rem,5vw,4rem)] leading-none font-semibold tabular-nums">
        {format === undefined ? Math.round(shown) : format(shown)}
      </dd>
      <dt className="order-2 text-sm font-semibold text-[#9AAAC0]">{label}</dt>
    </div>
  )
}

/** The trip's countries as passport pages: stamped, or a stamp to add once you have been. */
function TripPassport({ trip }: { trip: Trip }) {
  const passport = usePassport()
  const countries = tripReport(trip).countries
  const status = tripStatus(trip)
  const [message, setMessage] = useState<string | null>(null)

  async function toggle(code: string, name: string) {
    setMessage(null)
    try {
      if (passport.isStamped(code)) await passport.remove(code)
      else await passport.stamp(code, name)
    } catch {
      setMessage('The passport could not be updated. Please try again.')
    }
  }

  if (countries.length === 0) return null
  return (
    <Reveal className="flex flex-col gap-6">
      <div className="flex items-center gap-3">
        <PassportIcon className="size-6 text-[#FF9A52]" />
        <h3 className="jr-display text-[1.9rem] font-semibold">Your passport</h3>
      </div>
      <p className="max-w-xl text-sm leading-6 text-[#9AAAC0]">
        {status === 'upcoming'
          ? 'Once you have travelled, stamp the countries of this trip: they turn gold on your globe.'
          : 'Stamp the countries of this trip: they turn gold on your globe and count in your passport.'}
      </p>
      {passport.passport === null && passport.error === null ? (
        <div
          aria-hidden="true"
          className="h-28 rounded-[1.5rem] bg-white/[0.04] motion-safe:animate-pulse"
        />
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {countries.map((country) => {
            const stamped = passport.isStamped(country.code)
            const busy = passport.pending.has(country.code)
            return (
              <li
                key={country.code}
                className={`flex items-center gap-4 rounded-[1.5rem] p-5 ring-1 transition-colors ${
                  stamped ? 'bg-[#2A2213] ring-[#FFC53D]/40' : 'bg-[#0E1729] ring-white/8'
                }`}
              >
                <CountryFlag code={country.code} large />
                <div className="min-w-0 flex-1">
                  <p className="jr-display truncate text-xl font-semibold">{country.name}</p>
                  <p
                    className={`text-xs font-semibold ${stamped ? 'text-[#FFC53D]' : 'text-[#9AAAC0]'}`}
                  >
                    {stamped ? 'In your passport' : 'Not stamped yet'}
                  </p>
                </div>
                {(stamped || status !== 'upcoming') && (
                  <button
                    type="button"
                    disabled={busy || passport.error !== null}
                    aria-pressed={stamped}
                    onClick={() => void toggle(country.code, country.name)}
                    className={`flex h-10 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-xs font-bold ring-1 transition-colors disabled:opacity-50 ${
                      stamped
                        ? 'text-[#FFC53D] ring-[#FFC53D]/40 hover:bg-[#FFC53D]/10'
                        : 'bg-[#F47721] text-white ring-[#F47721] hover:bg-[#e0661a]'
                    }`}
                  >
                    <StampIcon className="size-3.5" strokeWidth="2.2" />
                    {stamped ? 'Remove' : 'Stamp'}
                    <span className="sr-only"> {country.name}</span>
                  </button>
                )}
              </li>
            )
          })}
        </ul>
      )}
      {(message ?? (passport.error !== null ? 'Your passport could not be loaded.' : null)) !==
        null && (
        <p role="alert" className="text-sm text-rose-300">
          {message ?? 'Your passport could not be loaded.'}
        </p>
      )}
    </Reveal>
  )
}

/** Chapter V: the trip in figures and its countries in the passport. */
export function GuideChapter({ trip }: { trip: Trip }) {
  const report = tripReport(trip)
  return (
    <section
      id={chapterDomId('guide')}
      aria-labelledby={`${chapterDomId('guide')}-title`}
      className="jr-chapter"
    >
      <ChapterHeader
        id="guide"
        title={
          <>
            Your travel <span className="jr-italic text-[#FFB27A]">guide</span>
          </>
        }
        lede="The trip in numbers, worked out from your dates and route, and the countries waiting in your passport."
      />
      <div className="flex flex-col gap-20">
        <Reveal>
          <dl className="grid grid-cols-2 gap-x-6 gap-y-10 lg:grid-cols-4">
            <Figure
              value={report.days}
              label={`${plural(report.days, 'day', 'days')} · ${report.nights} ${plural(report.nights, 'night', 'nights')}`}
            />
            <Figure value={report.cities} label={plural(report.cities, 'city', 'cities')} />
            <Figure
              value={report.countries.length}
              label={
                report.continents.length === 0
                  ? 'countries'
                  : `${plural(report.countries.length, 'country', 'countries')} · ${report.continents.join(', ')}`
              }
            />
            <Figure
              value={report.totalMeters}
              format={(value) => (report.totalMeters === 0 ? '—' : formatDistance(value))}
              label="straight-line distance"
            />
          </dl>
          {report.longestLeg !== null && (
            <p className="jr-italic mt-10 text-xl text-[#C9D3E1]">
              Longest leg: {report.longestLeg.from.name} to {report.longestLeg.to.name},{' '}
              {formatDistance(report.longestLeg.meters)}.
            </p>
          )}
        </Reveal>
        {report.countries.length === 0 ? (
          <JourneyEmpty icon={<PassportIcon />} title="Your passport is waiting">
            Add cities to this trip; their countries appear here, ready to be stamped after you
            travel.
          </JourneyEmpty>
        ) : (
          <TripPassport trip={trip} />
        )}
      </div>
    </section>
  )
}
