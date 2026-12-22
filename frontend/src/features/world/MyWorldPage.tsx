import {
  type ReactNode,
  useCallback,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
} from 'react'
import { PlusIcon, StampIcon } from '../../components/icons.tsx'
import { useAuth } from '../auth/authContext.ts'
import type { CountryOption } from '../destinations/types.ts'
import { usePassport } from '../passport/passportContext.ts'
import { useTrips } from '../trips/tripsContext.ts'
import { MidnightShell, Reveal, mjGlassButton, mjPrimary } from '../trips/pages/midnightUi.tsx'
import { useMediaQuery, usePageIntro, useReducedMotion } from '../trips/pages/midnightMotion.ts'
import '../trips/pages/myTrips.css'
import { readRoadTripRecord } from '../games/roadTripRecord.ts'
import { DescentToEarth } from './DescentToEarth.tsx'
import { focusPassportCountryField, plural } from './format.ts'
import { PassportReplay } from './PassportReplay.tsx'
import { REPLAY_STEP_MS, replayStops } from './replay.ts'
import { PassportMilestones } from './Milestones.tsx'
import { PassportBook } from './PassportBook.tsx'
import { Timeline } from './Timeline.tsx'
import { usePostcards } from './usePostcards.ts'
import { useWorldData } from './useWorldData.ts'
import { type WorldPick, WorldAtlas } from './WorldAtlas.tsx'
import { WorldErrorBanner, WorldSignedOut, WorldSkeleton } from './WorldStates.tsx'
import './myWorld.css'

/**
 * My World: where the user has been, looking back (My Trips looks ahead). The passport comes
 * first (stamps by hand and from finished trips, GET /users/me/passport), then the scratch
 * map, the timeline of finished trips and the badges (travel, and Pit Stop's game record).
 * Every figure can be traced back to a stamp, a trip or a game round.
 */
export function MyWorldPage({
  countries,
  onOpenTrip,
  onPlanTrip,
}: {
  countries: CountryOption[]
  onOpenTrip: (tripId: string) => void
  onPlanTrip: () => void
}) {
  const { status, openDialog } = useAuth()
  const passport = usePassport()
  const trips = useTrips()
  const [picked, setPickedState] = useState<WorldPick | null>(null)
  const mapRef = useRef<HTMLElement>(null)
  const playerRef = useRef<HTMLElement>(null)
  /** Passport Replay: the stop on screen and whether it plays on. null: the normal map. */
  const [replay, setReplay] = useState<{ index: number; playing: boolean } | null>(null)
  /** Any country picked (map, search, passport) leaves the replay and opens its panel. */
  const setPicked = (pick: WorldPick | null) => {
    setReplay(null)
    setPickedState(pick)
  }
  const wide = useMediaQuery('(min-width: 64rem)')
  const reduced = useReducedMotion()
  const stamps = passport.passport?.stamps ?? null
  const stats = passport.passport?.stats ?? null
  // Stamps of finished trips follow the trips: read the passport again on every visit.
  const refreshPassport = useEffectEvent(() => {
    if (status === 'signed-in') passport.retry()
  })
  useEffect(() => refreshPassport(), [])
  // Pit Stop's record (this browser), for its badges.
  const [game] = useState(readRoadTripRecord)

  const passportFailed = passport.error !== null
  const tripsFailed = trips.error !== null

  // Descent to Earth: plays on every entry of the page (each one mounts it). The scene waits
  // among the stars until the map has its data (the atlas is mounted once the passport and
  // the trips are in, and the map reports when its country shapes are drawn); rerenders,
  // stamps, panels and dialogs later on never start it again.
  const [mapReady, setMapReady] = useState(false)
  const onMapReady = useCallback(() => setMapReady(true), [])
  const entrance = usePageIntro(
    mapReady,
    { full: 3700, lite: 3500 },
    status === 'signed-out' || passportFailed || tripsFailed,
  )

  const { completed, cities, routes, stampedLines, years } = useWorldData(stamps, trips.items)

  // Postcards to past me: read with the page, kept in step with every save. Postcard mode
  // puts an envelope on each stamped country that has one.
  const postcards = usePostcards()
  const [postcardMode, setPostcardMode] = useState(false)
  const envelopes = useMemo(
    () =>
      new Map(
        (stamps ?? [])
          .filter((stamp) => postcards.byCode?.has(stamp.countryCode) === true)
          .map((stamp) => [stamp.countryCode, stamp.country]),
      ),
    [stamps, postcards.byCode],
  )

  // Passport Replay reads the stamps only; it never changes a stamp, a visit or a trip.
  const stops = useMemo(() => replayStops(stamps ?? []), [stamps])
  const lastStop = stops.dated.length - 1
  const replayIndex = replay === null ? 0 : Math.max(0, Math.min(replay.index, lastStop))
  const replayStamp = replay === null ? null : (stops.dated[replayIndex] ?? null)
  const replayMap = useMemo(
    () =>
      replay === null
        ? null
        : {
            stamped: new Map(
              stops.dated
                .slice(0, replayIndex + 1)
                .map((stamp) => [stamp.countryCode, stampedLines.get(stamp.countryCode) ?? '']),
            ),
            current: stops.dated[replayIndex]?.countryCode ?? null,
          },
    [replay, replayIndex, stops.dated, stampedLines],
  )
  // Playing: the next stop after a pause; reaching the last one ends the playing.
  useEffect(() => {
    if (replay?.playing !== true) return
    const timer = window.setTimeout(
      () =>
        setReplay((now) =>
          now === null
            ? now
            : now.index < lastStop
              ? { index: now.index + 1, playing: now.index + 1 < lastStop }
              : { ...now, playing: false },
        ),
      REPLAY_STEP_MS,
    )
    return () => window.clearTimeout(timer)
  }, [replay, lastStop])
  // The player comes into view when the replay starts.
  const replayOn = replay !== null
  useEffect(() => {
    if (replayOn)
      playerRef.current?.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'nearest' })
  }, [replayOn, reduced])
  const toggleReplay = () => {
    if (replay !== null) return setReplay(null)
    setPickedState(null)
    setReplay({ index: 0, playing: stops.dated.length > 0 })
  }
  const goToStop = (index: number) =>
    setReplay({ index: Math.max(0, Math.min(index, lastStop)), playing: false })
  const playPause = () =>
    setReplay((now) =>
      now === null
        ? now
        : now.playing
          ? { ...now, playing: false }
          : { index: now.index >= lastStop ? 0 : now.index, playing: true },
    )

  // One year of journeys in focus (map and timeline). A year whose trips are gone counts as none.
  const [pickedYear, setPickedYear] = useState<string | null>(null)
  const year = pickedYear !== null && years.includes(pickedYear) ? pickedYear : null
  const focusTrips = useMemo(
    () =>
      year === null
        ? null
        : new Set(completed.filter((trip) => trip.endDate.startsWith(year)).map((trip) => trip.id)),
    [completed, year],
  )

  /**
   * A country picked away from the map (a passport stamp, the country search) opens its page
   * on the map. On a wide screen the panel sits on the map, so the map comes into view; on a
   * narrow one the panel brings itself into view. `showMap` brings the map into view on every
   * screen (a stamp just added: its country lights up there).
   */
  const pickAndShow = (pick: WorldPick) => {
    // (setPicked also ends a replay.)
    setPicked(pick)
    if (wide || pick.showMap === true)
      mapRef.current?.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' })
  }

  // The country stamped a moment ago: it lights up once on the map (WorldMap `flash`).
  const [justStamped, setJustStamped] = useState<string | null>(null)
  useEffect(() => {
    if (justStamped === null) return
    const timer = window.setTimeout(() => setJustStamped(null), 2600)
    return () => window.clearTimeout(timer)
  }, [justStamped])
  /** A stamp saved in the passport: the map comes into view with its country picked. */
  const stampedInPassport = (code: string, name: string) => {
    setJustStamped(code)
    pickAndShow({ code, name, showMap: true })
  }
  /** A stamp saved in a country's panel: the panel (already on the map) shows that country. */
  const stampedInPanel = (code: string, name: string) => {
    setJustStamped(code)
    if (picked?.code !== code) setPicked({ code, name })
  }
  const pickInPassport = (code: string | null) => {
    if (code === null) return setPicked(null)
    const stamp = stamps?.find((item) => item.countryCode === code)
    pickAndShow({ code, name: stamp?.country ?? code })
  }

  const retry = () => {
    if (passportFailed) passport.retry()
    if (tripsFailed) trips.retry()
  }

  const loading =
    status === 'checking' ||
    (status === 'signed-in' &&
      (stamps === null || trips.items === null) &&
      !passportFailed &&
      !tripsFailed)
  // No stamp yet (none by hand, none from a finished trip): the page leads with the first one.
  const firstStamp = stamps !== null && stamps.length === 0

  let content: ReactNode
  if (status === 'signed-out') {
    content = (
      <WorldSignedOut onSignIn={() => openDialog('sign-in', 'Sign in to open your world.')} />
    )
  } else if (loading) {
    content = <WorldSkeleton />
  } else {
    content = (
      <>
        <div className="flex flex-col gap-6">
          <header className="mt-rise flex flex-col gap-3">
            <p className="text-[0.7rem] font-extrabold tracking-[0.3em] text-[#9AAAC0] uppercase">
              My World
            </p>
            <h2 className="mt-display text-[clamp(2.3rem,5vw,3.8rem)] leading-[0.98] font-medium text-[#F4F7FC]">
              Everywhere you have <span className="mt-italic text-[#FFB27A]">been</span>
            </h2>
            {firstStamp ? (
              <div className="flex flex-col items-start gap-4 pt-1">
                <p className="max-w-xl text-base leading-7 text-[#C9D3E1] sm:text-lg">
                  Stamp the countries you have been to: your passport fills up and they light up on
                  your map.
                </p>
                <div className="flex flex-wrap gap-2.5">
                  <button
                    type="button"
                    onClick={() => focusPassportCountryField(reduced)}
                    className={mjPrimary}
                  >
                    <StampIcon className="size-4.5" strokeWidth="2.2" />
                    Add your first stamp
                  </button>
                  <button type="button" onClick={onPlanTrip} className={mjGlassButton}>
                    <PlusIcon className="size-4" strokeWidth="2.6" />
                    Plan a trip
                  </button>
                </div>
              </div>
            ) : (
              stats !== null &&
              trips.items !== null && (
                <p className="text-base text-[#C9D3E1] sm:text-lg">
                  {[
                    plural(stats.countries, 'country or territory', 'countries & territories'),
                    plural(cities.length, 'city', 'cities'),
                    plural(stats.continents, 'continent', 'continents'),
                    plural(completed.length, 'journey', 'journeys'),
                  ].join(' · ')}
                </p>
              )
            )}
          </header>
          <WorldErrorBanner
            passportFailed={passportFailed}
            tripsFailed={tripsFailed}
            onRetry={retry}
          />
        </div>
        <Reveal>
          <PassportBook
            countries={countries}
            selected={replayStamp?.countryCode ?? picked?.code ?? null}
            pressed={replayStamp?.countryCode ?? null}
            onSelect={pickInPassport}
            onStamped={stampedInPassport}
          />
        </Reveal>
        <WorldAtlas
          ref={mapRef}
          stamped={stampedLines}
          cities={cities}
          routes={routes}
          picked={picked}
          onPick={setPicked}
          onFind={pickAndShow}
          countries={countries}
          completed={completed}
          onOpenTrip={onOpenTrip}
          onStamped={stampedInPanel}
          justStamped={justStamped}
          intro={entrance.intro}
          lite={entrance.lite}
          awakening={entrance.active}
          mapReady={mapReady}
          onMapReady={onMapReady}
          years={years}
          year={year}
          onYearChange={setPickedYear}
          focusTrips={focusTrips}
          canReplay={(stamps ?? []).length > 0}
          replay={replayMap}
          onReplay={toggleReplay}
          postcards={postcards}
          postcardMode={postcardMode}
          onPostcardMode={setPostcardMode}
          envelopes={envelopes}
          player={
            <PassportReplay
              ref={playerRef}
              dated={stops.dated}
              undated={stops.undated}
              index={replayIndex}
              playing={replay?.playing === true}
              onGo={goToStop}
              onPlayPause={playPause}
              onExit={() => setReplay(null)}
            />
          }
        />
        <Timeline
          trips={completed}
          onOpenTrip={onOpenTrip}
          year={year}
          onShowAllYears={() => setPickedYear(null)}
        />
        {stats !== null && trips.items !== null && (
          <PassportMilestones
            counts={{
              countries: stats.countries,
              cities: cities.length,
              continents: stats.continents,
              journeys: completed.length,
            }}
            game={game}
          />
        )}
      </>
    )
  }

  return (
    <MidnightShell label="My World">
      {entrance.active && (
        <DescentToEarth go={entrance.playing} lite={entrance.lite} onSkip={entrance.skip} />
      )}
      <h1 id="dashboard-world-title" tabIndex={-1} className="sr-only">
        My World
      </h1>
      {/* The same column as the floating navigation bar (Navbar: px-3 sm:px-4, 78rem). */}
      <div className="relative px-3 pt-24 pb-28 sm:px-4 sm:pt-28">
        <div className="mx-auto flex w-full max-w-[78rem] flex-col gap-14 sm:gap-20">{content}</div>
      </div>
    </MidnightShell>
  )
}
