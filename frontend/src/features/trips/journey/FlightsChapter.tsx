import { ExternalIcon } from '../../../components/icons.tsx'
import { CountryFlag } from '../../countries/CountryFlag.tsx'
import { formatDistance } from '../../destinations/distance.ts'
import { flightSearchUrl, formatDayMonth, parseDay, tripLegs } from '../tripInsights.ts'
import type { Trip } from '../types.ts'
import { PlaneGlyph, Reveal } from '../pages/midnightUi.tsx'
import { chapterDomId, pad, plural } from './journey.ts'
import { ChapterHeader, JourneyEmpty, OutLink } from './journeyUi.tsx'

function estimatedFlight(meters: number): string {
  const minutes = Math.round(((meters / 1000 / 800) * 60 + 30) / 5) * 5
  const hours = Math.floor(minutes / 60)
  return hours === 0 ? `${minutes} min` : `${hours}h ${pad(minutes % 60)}m`
}

function SearchLink({ href, children }: { href: string; children: string }) {
  return (
    <OutLink
      href={href}
      className="mj-btn-primary inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-full px-5 text-sm font-bold text-white"
    >
      {children}
      <ExternalIcon className="size-3.5" />
      <span className="sr-only">(Google Flights, opens in a new tab)</span>
    </OutLink>
  )
}

/** One ticket-like row: a dated arrival or departure, or a leg between two stops. */
function Ticket({
  index,
  label,
  from,
  to,
  note,
  href,
  action,
}: {
  index: number
  label: string
  from: { name: string; country: string | null; code: string | null }
  to: { name: string; country: string | null; code: string | null }
  note: string
  href: string
  action: string
}) {
  return (
    <Reveal as="li" index={index}>
      <article className="group grid overflow-hidden rounded-[1.75rem] border border-white/8 bg-[#0E1729] transition-colors duration-500 hover:border-white/16 lg:grid-cols-[minmax(0,1fr)_16rem]">
        <div className="flex flex-col gap-5 p-6 sm:p-8">
          <p className="text-[0.68rem] font-extrabold tracking-[0.24em] text-[#FF9A52] uppercase">
            {label}
          </p>
          <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-3 sm:gap-6">
            {[from, null, to].map((end, position) =>
              end === null ? (
                <span
                  key="line"
                  aria-hidden="true"
                  className="relative flex w-14 items-center sm:w-36"
                >
                  <span className="size-1.5 rounded-full bg-[#9AAAC0]" />
                  <span className="h-px flex-1 border-t border-dashed border-white/25" />
                  <span className="size-1.5 rounded-full bg-[#F47721]" />
                  <PlaneGlyph className="absolute left-1/2 size-5 -translate-x-1/2 text-[#FF9A52] transition-transform duration-700 group-hover:translate-x-[70%] motion-reduce:transition-none" />
                </span>
              ) : (
                <div key={position} className={`min-w-0 ${position === 2 ? 'text-right' : ''}`}>
                  <p className="jr-display truncate text-[1.5rem] leading-tight font-semibold sm:text-[2.2rem]">
                    {end.name}
                  </p>
                  {end.country !== null && end.code !== null && (
                    <p
                      className={`mt-1 flex items-center gap-1.5 truncate text-xs font-semibold text-[#9AAAC0] ${
                        position === 2 ? 'justify-end' : ''
                      }`}
                    >
                      <CountryFlag code={end.code} />
                      {end.country}
                    </p>
                  )}
                </div>
              ),
            )}
          </div>
          <p className="text-xs text-[#9AAAC0]">{note}</p>
        </div>
        <div className="relative flex flex-col justify-center gap-3 border-t border-dashed border-white/12 bg-white/[0.02] p-6 sm:p-8 lg:border-t-0 lg:border-l">
          <SearchLink href={href}>{action}</SearchLink>
        </div>
      </article>
    </Reveal>
  )
}

/**
 * Chapter IV: flight searches built from the trip's real dates and route. TRIPLY has no flight
 * data of its own, so nothing here is a fare or a schedule: each row opens Google Flights.
 */
export function FlightsChapter({ trip }: { trip: Trip }) {
  const legs = tripLegs(trip)
  const first = trip.destinations[0]
  const last = trip.destinations.at(-1)
  const startLabel = formatDayMonth(parseDay(trip.startDate))
  const endLabel = formatDayMonth(parseDay(trip.endDate))
  const home = { name: 'Your city', country: null, code: null }

  return (
    <section
      id={chapterDomId('flights')}
      aria-labelledby={`${chapterDomId('flights')}-title`}
      className="jr-chapter"
    >
      <ChapterHeader
        id="flights"
        title={
          first === undefined ? (
            'Flights, once there is a route'
          ) : (
            <>
              <span className="jr-italic text-[#FFB27A]">{legs.length + 2}</span>{' '}
              {plural(legs.length + 2, 'flight', 'flights')} to search
            </>
          )
        }
        lede="TRIPLY does not sell or store flights. Each search below opens Google Flights with your route and, where the trip fixes it, your real date."
      />
      {first === undefined || last === undefined ? (
        <JourneyEmpty icon={<PlaneGlyph />} title="No flights to search yet">
          Add a city to your trip: the way there, every leg between stops and the way home become
          searches here.
        </JourneyEmpty>
      ) : (
        <ol className="flex flex-col gap-4">
          <Ticket
            index={0}
            label={`Getting there · ${startLabel}`}
            from={home}
            to={{ name: first.name, country: first.country, code: first.countryCode }}
            note="Departing on your trip's first day. Google Flights starts from your location; change it there."
            href={flightSearchUrl(null, first.name, trip.startDate)}
            action={`Search ${startLabel}`}
          />
          {legs.map((leg, index) => (
            <Ticket
              key={`${leg.from.id}-${leg.to.id}`}
              index={index + 1}
              label={`Leg ${pad(index + 1)} · ${formatDistance(leg.meters)} · ~${estimatedFlight(leg.meters)}`}
              from={{ name: leg.from.name, country: leg.from.country, code: leg.from.countryCode }}
              to={{ name: leg.to.name, country: leg.to.country, code: leg.to.countryCode }}
              note={`The day of this leg is not set (cities have no dates yet): pick one between ${startLabel} and ${endLabel}.${
                leg.meters < 300_000 ? ' Under 300 km: rail or road may be quicker.' : ''
              }`}
              href={flightSearchUrl(leg.from.name, leg.to.name)}
              action="Search this leg"
            />
          ))}
          <Ticket
            index={legs.length + 1}
            label={`Heading home · ${endLabel}`}
            from={{ name: last.name, country: last.country, code: last.countryCode }}
            to={home}
            note="Returning on your trip's last day. Set your home airport on Google Flights."
            href={flightSearchUrl(last.name, null, trip.endDate)}
            action={`Search ${endLabel}`}
          />
        </ol>
      )}
    </section>
  )
}
