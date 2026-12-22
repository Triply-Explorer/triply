import { type ReactNode, type Ref, useMemo } from 'react'
import { PlayIcon } from '../../components/icons.tsx'
import type { CountryOption } from '../destinations/types.ts'
import type { Trip } from '../trips/types.ts'
import { CountryFinder } from './CountryFinder.tsx'
import { CountryPanel } from './CountryPanel.tsx'
import { MAP_FRAME } from './format.ts'
import { EnvelopeIcon, type PostcardFace } from './PassportPostcard.tsx'
import type { Postcards } from './usePostcards.ts'
import { type MapCity, type MapRoute, WorldMap } from './WorldMap.tsx'
import { YearFilter } from './YearFilter.tsx'

/** A country (and maybe one of its cities) open in the country panel. */
export interface WorldPick {
  code: string
  name: string
  cityId?: string
  /** The page brings the map into view itself (the panel does not scroll on its own). */
  showMap?: boolean
  /** Opened from an envelope (Postcard mode): the stamp card starts turned over. */
  face?: PostcardFace
}

const legendChip =
  'mw-stat inline-flex h-8 items-center gap-2 rounded-full px-3 text-[0.7rem] font-bold text-white/90'

/** What the map's colours and lines mean. */
function MapLegend({ hasRoutes }: { hasRoutes: boolean }) {
  return (
    <ul
      aria-label="Map legend"
      className="mw-intro-late pointer-events-none absolute bottom-3 left-3 flex flex-col items-start gap-1.5 sm:bottom-5 sm:left-5 sm:flex-row"
    >
      <li className={legendChip}>
        <span
          aria-hidden="true"
          className="size-2.5 rounded-sm bg-[#F47721] shadow-[0_0_8px_1px_rgb(244_119_33/0.7)]"
        />
        Stamped country
      </li>
      <li className={legendChip}>
        <span
          aria-hidden="true"
          className="size-2 rounded-full bg-[#FFD2AD] shadow-[0_0_8px_2px_rgb(255_154_82/0.7)]"
        />
        City from a completed trip
      </li>
      {hasRoutes && (
        <li className={legendChip}>
          <svg aria-hidden="true" viewBox="0 0 18 4" className="h-1 w-4.5">
            <path
              d="M1 2H17"
              stroke="#FFB27A"
              strokeWidth="2"
              strokeDasharray="3 2.5"
              strokeLinecap="round"
            />
          </svg>
          Route of a completed trip
        </li>
      )}
    </ul>
  )
}

/**
 * The scratch map section: the heading with the country search, the map with its legend and
 * the panel of the picked country (beside the map on a wide screen, under it otherwise).
 */
export function WorldAtlas({
  ref,
  stamped,
  cities,
  routes,
  picked,
  onPick,
  onFind,
  countries,
  completed,
  onOpenTrip,
  onStamped,
  justStamped,
  intro,
  lite,
  awakening,
  mapReady,
  onMapReady,
  years,
  year,
  onYearChange,
  focusTrips,
  canReplay,
  replay,
  onReplay,
  player,
  postcards,
  postcardMode,
  onPostcardMode,
  envelopes,
}: {
  ref?: Ref<HTMLElement>
  stamped: ReadonlyMap<string, string>
  cities: MapCity[]
  routes: MapRoute[]
  picked: WorldPick | null
  onPick: (pick: WorldPick | null) => void
  /** A country found with the search: picked, and brought into view. */
  onFind: (pick: WorldPick) => void
  countries: CountryOption[]
  completed: Trip[]
  onOpenTrip: (tripId: string) => void
  /** A stamp added in the country panel was saved. */
  onStamped: (code: string, name: string) => void
  /** The country stamped a moment ago, lit up once on the map. */
  justStamped: string | null
  /** The page's opening plays (Descent to Earth, then the map's awakening). */
  intro: boolean
  lite: boolean
  awakening: boolean
  mapReady: boolean
  onMapReady: () => void
  /** Years with a completed journey, newest first. */
  years: string[]
  /** The year in focus, or null for all of them. */
  year: string | null
  onYearChange: (year: string | null) => void
  /** Ids of the trips of the year in focus (null: all). */
  focusTrips: ReadonlySet<string> | null
  /** There are stamps (to replay, or to write postcards for). */
  canReplay: boolean
  /**
   * Passport Replay is on: the map shows the stops reached so far (`stamped`) and the stop on
   * screen (`current`) instead of the whole passport. null: the normal map.
   */
  replay: { stamped: ReadonlyMap<string, string>; current: string | null } | null
  /** Starts or ends the replay. */
  onReplay: () => void
  /** The replay's player, shown under the map while it is on. */
  player: ReactNode
  /** The user's postcards to past me. */
  postcards: Postcards
  /** Postcard mode: an envelope on each country with a postcard. */
  postcardMode: boolean
  onPostcardMode: (on: boolean) => void
  /** Countries with a postcard and a stamp (code → name), for the envelopes. */
  envelopes: ReadonlyMap<string, string>
}) {
  const replaying = replay !== null
  // While replaying, the cities and routes of trips step back: the stamps tell the story.
  const noTrips = useMemo(() => new Set<string>(), [])
  return (
    <section
      ref={ref}
      aria-labelledby="world-map-title"
      className={`flex scroll-mt-24 flex-col gap-3 ${intro ? '' : 'mt-rise'} ${lite ? 'mw-lite' : ''} ${
        awakening ? 'mw-awakening' : ''
      } ${mapReady ? 'mw-awakening-ready' : ''}`}
      style={intro ? { ['--mw-t0' as string]: '1800ms' } : { animationDelay: '80ms' }}
    >
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex flex-col gap-2">
          <p className="text-[0.7rem] font-extrabold tracking-[0.3em] text-[#9AAAC0] uppercase">
            Scratch map
          </p>
          <h2
            id="world-map-title"
            className="mt-display text-[clamp(1.9rem,3.4vw,2.6rem)] leading-none font-medium text-[#F4F7FC]"
          >
            Your world, <span className="mt-italic text-[#FFB27A]">uncovered</span>
          </h2>
          {canReplay && (
            <div className="mt-2 flex flex-wrap gap-2">
              <button
                type="button"
                aria-pressed={replaying}
                onClick={onReplay}
                className={`inline-flex h-10 items-center gap-2 rounded-full px-4 text-sm font-bold ${
                  replaying ? 'bg-[#FF9A52] text-[#1d1611]' : 'mj-btn-glass text-[#F4F7FC]'
                }`}
              >
                <PlayIcon className="size-4" />
                Replay my world
              </button>
              <button
                type="button"
                aria-pressed={postcardMode}
                onClick={() => onPostcardMode(!postcardMode)}
                className={`inline-flex h-10 items-center gap-2 rounded-full px-4 text-sm font-bold ${
                  postcardMode ? 'bg-[#FF9A52] text-[#1d1611]' : 'mj-btn-glass text-[#F4F7FC]'
                }`}
              >
                <EnvelopeIcon className="size-4" />
                Postcard mode
              </button>
            </div>
          )}
        </div>
        <div className="flex w-full flex-col gap-1.5 sm:w-80">
          <CountryFinder
            countries={countries}
            stamped={stamped}
            onPick={(code, name) => onFind({ code, name })}
            describedBy="world-finder-help"
          />
          <p id="world-finder-help" className="px-1 text-xs text-[#9AAAC0]">
            Search or select a country to add a stamp
          </p>
        </div>
      </div>
      {postcardMode && !replaying && postcards.failed && (
        <p role="status" className="flex flex-wrap items-center gap-2 px-1 text-sm text-[#C9D3E1]">
          Your postcards could not be loaded.
          <button
            type="button"
            onClick={postcards.retry}
            className="font-bold text-[#FFB27A] underline underline-offset-4"
          >
            Try again
          </button>
        </p>
      )}
      {postcardMode && !replaying && postcards.byCode !== null && envelopes.size === 0 && (
        <p role="status" className="px-1 text-sm text-[#C9D3E1]">
          No postcards yet: open a stamped country and choose “Write a postcard”.
        </p>
      )}
      {!replaying && years.length > 1 && (
        <YearFilter years={years} year={year} onChange={onYearChange} />
      )}
      <div className="lg:relative">
        <div className="@container relative">
          <WorldMap
            stamped={replay?.stamped ?? stamped}
            cities={cities}
            routes={routes}
            selected={replaying ? replay.current : (picked?.code ?? null)}
            selectedCity={replaying ? null : (picked?.cityId ?? null)}
            onSelect={(code, name, cityId) => onPick(code === null ? null : { code, name, cityId })}
            awakening={awakening}
            onReady={onMapReady}
            focusTrips={replaying ? noTrips : focusTrips}
            flash={replaying ? replay.current : justStamped}
            envelopes={postcardMode && !replaying ? envelopes : null}
            onEnvelope={(code, name) => onPick({ code, name, face: 'postcard' })}
            className={MAP_FRAME}
          />
          <MapLegend hasRoutes={routes.length > 0} />
        </div>
        {!replaying && picked !== null && (
          <CountryPanel
            key={`${picked.code}-${picked.cityId ?? ''}-${picked.face ?? ''}`}
            code={picked.code}
            name={picked.name}
            cityId={picked.cityId ?? null}
            countries={countries}
            completed={completed}
            onOpenTrip={onOpenTrip}
            onClose={() => onPick(null)}
            onStamped={onStamped}
            scrollIntoView={picked.showMap !== true}
            postcards={postcards}
            initialFace={picked.face ?? 'stamp'}
            className="mt-3 scroll-mt-24 lg:absolute lg:top-5 lg:right-[4.75rem] lg:mt-0 lg:max-h-[calc(100%-2.5rem)] lg:w-[23rem] lg:overflow-y-auto"
          />
        )}
      </div>
      {replaying && player}
    </section>
  )
}
