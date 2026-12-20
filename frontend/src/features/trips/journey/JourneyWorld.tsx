import {
  type CSSProperties,
  type PointerEvent,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { ArrowLeftIcon, MuseumIcon, PlusIcon } from '../../../components/icons.tsx'
import type { DestinationPhoto } from '../../destinations/media.ts'
import { STATUS_LABEL, tripCountdown, tripDays } from '../tripInsights.ts'
import { useTrips } from '../tripsContext.ts'
import { type Trip, canEditTrip, formatTripDates, tripStatus } from '../types.ts'
import {
  tripCoverTransition,
  useMediaQuery,
  useReducedMotion,
  withViewTransition,
} from '../pages/midnightMotion.ts'
import { PlaneGlyph, mjPrimary } from '../pages/midnightUi.tsx'
import { CategoryScene, SceneImage, WorldDoors } from './WorldDoors.tsx'
import { chapterDomId, plural } from './journey.ts'
import { JourneyEmpty, OutLink } from './journeyUi.tsx'
import { TravellersStrip } from './TravellersStrip.tsx'
import {
  CLOUDS_PHOTO,
  MIST,
  type PortalView,
  formatCoordinates,
  introSeen,
  largeVersion,
  licenceLine,
  photoLicence,
  rememberIntro,
  useCityConditions,
  useCityScene,
  useLocalTime,
  vapourTexture,
} from './worldScene.ts'
import './world.css'

/** The full opening, from the moment the clouds and the city photo are ready (ms). */
const FULL_STEPS = { part: 2600, title: 4500, done: 7400 }
/** A trip opened in the last 12 hours: the clouds simply open. */
const SHORT_STEPS = { part: 60, title: 650, done: 2200 }
/** Longest wait for the photos before the opening plays anyway (the vapour needs nothing). */
const READY_TIMEOUT_MS = 3500

const VAPOUR_DEEP = vapourTexture(7, 2.4)
const VAPOUR_MID = vapourTexture(19, 2.9, '0.0022 0.0044')
const VAPOUR_NEAR = vapourTexture(31, 3.6, '0.0016 0.003')

type Stage =
  | { kind: 'intro'; short: boolean }
  | { kind: 'world' }
  | { kind: 'category'; index: number; view: PortalView | null }

type Phase = 'veil' | 'part' | 'title'

const rise = (step: number) => ({ '--d': step }) as CSSProperties

function Credit({ label, photo }: { label: string; photo: DestinationPhoto }) {
  const text = `${label}: ${licenceLine(photo.photographer, photoLicence(photo))}`
  return photo.sourceUrl === null ? (
    <span>{text}</span>
  ) : (
    <OutLink href={photo.sourceUrl} className="hover:text-[#F4F7FC]">
      {text}
    </OutLink>
  )
}

/** Local time, the weather and the coordinates, as small glass labels. */
function Conditions({ trip, city }: { trip: Trip; city: Trip['destinations'][number] }) {
  const conditions = useCityConditions(city, trip)
  const time = useLocalTime(conditions.timezone)
  const weather = conditions.weather
  const chip =
    'jw-glass inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs font-semibold text-[#E3E9F2]'
  return (
    <>
      <ul aria-label={`${city.name} now`} className="flex flex-wrap items-center gap-2">
        {time !== null && conditions.timezone !== null && (
          <li className={chip}>
            <span className="text-[0.62rem] font-extrabold tracking-[0.2em] text-[#FFB27A] uppercase">
              Local time
            </span>
            <span className="text-[#F4F7FC] tabular-nums">{time}</span>
            <span className="hidden text-[#9AAAC0] sm:inline">
              {conditions.timezone.replace(/_/g, ' ')}
            </span>
          </li>
        )}
        {weather !== null && (
          <li className={chip}>
            <span className="text-[0.62rem] font-extrabold tracking-[0.2em] text-[#FFB27A] uppercase">
              {weather.label}
            </span>
            <span className="text-[#F4F7FC] tabular-nums">
              {weather.max}° / {weather.min}°
            </span>
            <span className="text-[#C9D3E1]">{weather.description}</span>
          </li>
        )}
        <li className={`${chip} hidden tabular-nums sm:inline-flex`}>
          {formatCoordinates(city.latitude, city.longitude)}
        </li>
      </ul>
      {conditions.description !== null && (
        <p className="line-clamp-3 max-w-xl text-[0.95rem] leading-relaxed text-[#D5DDE8] [text-shadow:0_2px_14px_rgb(4_7_14/0.9)] sm:line-clamp-none">
          {conditions.description}
        </p>
      )}
    </>
  )
}

/**
 * The trip as a world: the camera flies through the clouds until they part on the first
 * city's own photo; the trip's name, dates, local time and weather settle over it; below
 * wait the city's five doors, then the trip's chapters. A door grows into its category.
 * Every word and photo comes from the trip and the destination services, for any city.
 */
export function JourneyWorld({
  trip,
  onBack,
  nav,
  children,
}: {
  trip: Trip
  onBack: () => void
  /** The chapter rail, shown once the world is open. */
  nav: ReactNode
  /** The chapters after the doors. */
  children: ReactNode
}) {
  const trips = useTrips()
  const reduced = useReducedMotion()
  const desktop = useMediaQuery('(min-width: 768px)')
  const stops = trip.destinations
  const first = stops[0] ?? null
  const [chosen, setChosen] = useState<string | null>(null)
  const doorsCity = stops.find((item) => item.id === chosen) ?? first
  const scene = useCityScene(first)
  const doorsScene = useCityScene(doorsCity)

  // A trip opened recently gets the short opening; reduced motion or no city, none.
  const [stage, setStage] = useState<Stage>(() =>
    reduced || first === null ? { kind: 'world' } : { kind: 'intro', short: introSeen(trip.id) },
  )
  const [phase, setPhase] = useState<Phase>('veil')
  const [cloudsIn, setCloudsIn] = useState(false)
  const [heroDone, setHeroDone] = useState<string | null>(null)
  const [timedOut, setTimedOut] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const savedScroll = useRef(0)
  const savedDoor = useRef(0)

  const hero = scene.hero
  const heroSrc = hero === null ? null : largeVersion(hero, desktop ? 2400 : 1200)
  const backdrop = scene.backdrop
  const heroReady = scene.settled && (hero === null || heroDone === hero.id)
  const ready = (cloudsIn && heroReady) || timedOut

  // The cloud photo, loaded before the opening starts (the vapour layers need nothing).
  useEffect(() => {
    const image = new Image()
    image.onload = image.onerror = () => setCloudsIn(true)
    image.src = CLOUDS_PHOTO.src
    const timer = window.setTimeout(() => setTimedOut(true), READY_TIMEOUT_MS)
    return () => window.clearTimeout(timer)
  }, [])

  // The opening: the clouds hold while the photos load, then part on the city.
  useEffect(() => {
    if (!ready || stage.kind !== 'intro') return
    const steps = stage.short ? SHORT_STEPS : FULL_STEPS
    const timers = [
      window.setTimeout(() => setPhase('part'), steps.part),
      window.setTimeout(() => setPhase('title'), steps.title),
      window.setTimeout(() => {
        rememberIntro(trip.id)
        setStage({ kind: 'world' })
      }, steps.done),
    ]
    return () => timers.forEach((timer) => window.clearTimeout(timer))
  }, [ready, stage, trip.id])

  const skip = () => {
    rememberIntro(trip.id)
    setPhase('title')
    setStage({ kind: 'world' })
  }

  // The app's own bar steps aside while the clouds play and comes back (a short fade) once the
  // opening ends or is skipped. Only this attribute hides it, and only this page sets it.
  const inOpening = stage.kind === 'intro'
  useLayoutEffect(() => {
    if (!inOpening) return
    const html = document.documentElement
    html.dataset.journeyIntro = 'on'
    return () => {
      html.dataset.journeyIntro = 'off'
      window.setTimeout(() => {
        if (html.dataset.journeyIntro === 'off') delete html.dataset.journeyIntro
      }, 800)
    }
  }, [inOpening])

  // Esc or Enter skips the opening.
  useEffect(() => {
    if (stage.kind !== 'intro') return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' || event.key === 'Enter') skip()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  // Scroll depth (0 → 1 over the first screen) dims the city and brings up the backdrop;
  // far below, the city's endless motion pauses.
  useEffect(() => {
    const region = scroller.current
    if (stage.kind === 'category' || region === null) return
    let frame = 0
    const update = () => {
      frame = 0
      const height = region.clientHeight || 1
      const depth = Math.min(1, Math.max(0, region.scrollTop / height))
      root.current?.style.setProperty('--sp', depth.toFixed(3))
      root.current?.toggleAttribute('data-deep', region.scrollTop > height * 1.6)
    }
    const onScroll = () => {
      if (frame === 0) frame = window.requestAnimationFrame(update)
    }
    update()
    region.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      region.removeEventListener('scroll', onScroll)
      window.cancelAnimationFrame(frame)
    }
  }, [stage.kind])

  // Opening a door starts at its top (and focuses its title); coming back returns to the doors.
  const lastKind = useRef(stage.kind)
  useLayoutEffect(() => {
    const region = scroller.current
    const was = lastKind.current
    lastKind.current = stage.kind
    if (region === null) return
    if (stage.kind === 'category') {
      region.scrollTop = 0
      document.getElementById('jw-category-title')?.focus({ preventScroll: true })
    } else if (was === 'category') {
      region.scrollTop = savedScroll.current
      region
        .querySelectorAll<HTMLElement>('.jw-portal')
        [savedDoor.current]?.focus({ preventScroll: true })
    }
  }, [stage])

  const lean = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== 'mouse' || reduced || stage.kind === 'category') return
    root.current?.style.setProperty('--px', (event.clientX / window.innerWidth - 0.5).toFixed(3))
    root.current?.style.setProperty('--py', (event.clientY / window.innerHeight - 0.5).toFixed(3))
  }

  const openDoor = (index: number, view: PortalView | null) => {
    savedScroll.current = scroller.current?.scrollTop ?? 0
    savedDoor.current = index
    withViewTransition(() => setStage({ kind: 'category', index, view }))
  }

  const toDoors = () =>
    document
      .getElementById(chapterDomId('discover'))
      ?.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' })

  const inIntro = stage.kind === 'intro'
  const shownPhase: Phase = inIntro ? phase : 'title'
  const status = tripStatus(trip)
  const days = tripDays(trip)
  // The trip's card photo morphs into the clouds on the way in, and back out of the city.
  const coverName = tripCoverTransition(trip.id)

  return (
    <div
      ref={root}
      onPointerMove={lean}
      data-stage={inIntro && !ready ? 'loading' : stage.kind}
      data-intro={inIntro ? (stage.short ? 'short' : 'full') : undefined}
      data-phase={shownPhase}
      className="mj-root jw-root absolute inset-0 z-30 overflow-hidden bg-[#05080f] text-[#F4F7FC]"
    >
      {stage.kind !== 'category' && (
        <>
          {/* The world itself: the city, its air and its light, held behind the page. */}
          <div aria-hidden="true" className="jw-stage">
            <div className="jw-city-wrap" style={inIntro ? undefined : coverName}>
              <div
                className="jw-city-fallback"
                style={{ backgroundColor: hero?.color ?? undefined }}
              />
              {hero !== null && heroSrc !== null && (
                <SceneImage
                  key={hero.id}
                  large={heroSrc}
                  small={hero.url}
                  position={hero.position}
                  alt=""
                  className="jw-city"
                  onSettled={() => setHeroDone(hero.id)}
                />
              )}
            </div>
            {backdrop !== null && backdrop.id !== hero?.id && (
              <div className="jw-back">
                <SceneImage
                  key={backdrop.id}
                  large={largeVersion(backdrop, desktop ? 1600 : 900)}
                  small={backdrop.url}
                  position={backdrop.position}
                  alt=""
                  lazy
                  className="jw-back-img"
                />
              </div>
            )}
            <div className="jw-mist jw-mist-far" style={{ '--tex': MIST } as CSSProperties} />
            <div
              className="jw-mist jw-mist-near"
              style={{ '--tex': VAPOUR_MID } as CSSProperties}
            />
            <div className="jw-light" />
            <div className="jw-grade" />
            <div className="jw-dim" />
            <div className="jw-navfade" />
          </div>

          {/* The opening: flying through two cloud decks until they part on the city. */}
          {inIntro && (
            <div aria-hidden="true" className="jw-veil" style={coverName}>
              <div className="jw-veil-base" />
              <div className="jw-layer jw-layer-deck">
                <div
                  className="jw-fly jw-fly-slow jw-photo jw-photo-deck"
                  style={{ backgroundImage: `url("${CLOUDS_PHOTO.src}")` }}
                />
              </div>
              <div className="jw-layer jw-layer-left">
                <div
                  className="jw-fly jw-fly-mid jw-photo jw-photo-bank"
                  style={{ backgroundImage: `url("${CLOUDS_PHOTO.src}")` }}
                />
              </div>
              <div className="jw-layer jw-layer-right">
                <div
                  className="jw-fly jw-fly-mid jw-photo jw-photo-bank jw-photo-mirror"
                  style={{ backgroundImage: `url("${CLOUDS_PHOTO.src}")` }}
                />
              </div>
              <div className="jw-layer jw-layer-vapour">
                <div
                  className="jw-fly jw-fly-slow jw-vapour"
                  style={{ '--tex': VAPOUR_DEEP } as CSSProperties}
                />
              </div>
              <div className="jw-layer jw-layer-near-left">
                <div
                  className="jw-fly jw-fly-fast jw-vapour jw-vapour-near"
                  style={{ '--tex': VAPOUR_NEAR } as CSSProperties}
                />
              </div>
              <div className="jw-layer jw-layer-near-right">
                <div
                  className="jw-fly jw-fly-fast jw-vapour jw-vapour-near jw-photo-mirror"
                  style={{ '--tex': VAPOUR_MID } as CSSProperties}
                />
              </div>
              <div className="jw-rays" />
              <div className="jw-sun" />
            </div>
          )}
        </>
      )}

      <div ref={scroller} role="region" aria-label={trip.name} className="jw-scroll mj-scroll">
        {stage.kind === 'category' && doorsCity !== null ? (
          <CategoryScene
            key={`${doorsCity.id}-${stage.index}`}
            city={doorsCity}
            index={stage.index}
            opened={stage.view}
            onBack={() => withViewTransition(() => setStage({ kind: 'world' }))}
            onSwitch={(index) => {
              savedDoor.current = index
              withViewTransition(() => setStage({ kind: 'category', index, view: null }))
            }}
          />
        ) : (
          <>
            <header className="jw-hero relative flex min-h-full flex-col px-5 pt-25 pb-[calc(6rem+env(safe-area-inset-bottom))] sm:px-10 md:pb-[9svh] md:pl-[6vw]">
              <button
                type="button"
                onClick={onBack}
                className="jw-glass jw-rise inline-flex h-10 items-center gap-1.5 self-start rounded-full px-4 text-sm font-bold text-[#F4F7FC] hover:bg-white/15"
                style={rise(0)}
              >
                <ArrowLeftIcon className="size-4" strokeWidth="2.4" />
                All trips
              </button>

              <div className="jw-title mt-auto flex max-w-230 flex-col gap-5 pt-16">
                <p
                  className="jw-rise flex flex-wrap items-center gap-3 text-[0.68rem] font-extrabold tracking-[0.32em] text-[#FFB27A] uppercase"
                  style={rise(0)}
                >
                  <span aria-hidden="true" className="h-px w-10 bg-[#FFB27A]/70" />
                  Beyond the map
                  <span className="tracking-[0.2em] text-[#F4F7FC]/80">
                    {STATUS_LABEL[status]} · {tripCountdown(trip)}
                  </span>
                </p>
                <h1
                  id="dashboard-trips-title"
                  tabIndex={-1}
                  className="jw-rise jr-display text-[clamp(2.8rem,8.4vw,7.6rem)] leading-[0.9] font-semibold wrap-break-word outline-none [text-shadow:0_10px_50px_rgb(4_7_14/0.55)]"
                  style={rise(1)}
                >
                  {trip.name}
                </h1>
                <p
                  className="jw-rise text-lg text-[#E3E9F2] [text-shadow:0_2px_18px_rgb(4_7_14/0.8)] sm:text-xl"
                  style={rise(2)}
                >
                  {first !== null && (
                    <>
                      <span className="jr-italic text-[#FFB27A]">{first.name}</span>,{' '}
                      {first.country} ·{' '}
                    </>
                  )}
                  <span className="text-[#C9D3E1]">
                    {formatTripDates(trip)} · {days} {plural(days, 'day', 'days')}
                  </span>
                </p>
                {stops.length > 1 && (
                  <ol
                    aria-label="Route"
                    className="jw-rise -mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1"
                    style={rise(2)}
                  >
                    {stops.map((stop, index) => (
                      <li key={stop.id} className="flex items-center gap-2.5">
                        {index > 0 && <PlaneGlyph className="size-3.5 text-[#FF9A52]" />}
                        <span className="jr-display text-lg text-[#F4F7FC]">{stop.name}</span>
                      </li>
                    ))}
                  </ol>
                )}
                {first !== null && (
                  <div className="jw-rise flex flex-col gap-4" style={rise(3)}>
                    <Conditions trip={trip} city={first} />
                  </div>
                )}
                <div className="jw-rise flex flex-wrap gap-2.5 pt-1" style={rise(4)}>
                  {first !== null && (
                    <button
                      type="button"
                      onClick={toDoors}
                      className="jw-glass jw-enter h-12 rounded-full px-5 text-[0.95rem] font-bold text-[#F4F7FC]"
                    >
                      Five doors into {(doorsCity ?? first).name}
                      <span aria-hidden="true" className="jw-enter-arrow">
                        ↓
                      </span>
                    </button>
                  )}
                  {canEditTrip(trip) && (
                    <button
                      type="button"
                      onClick={() => trips.openPlanner({ kind: 'view', tripId: trip.id })}
                      className={mjPrimary}
                    >
                      {first === null ? (
                        <>
                          <PlusIcon className="size-4" strokeWidth="2.6" />
                          Add your first city
                        </>
                      ) : (
                        'Edit trip & route'
                      )}
                    </button>
                  )}
                </div>
                <TravellersStrip trip={trip} className="jw-rise max-w-xl" style={rise(5)} />
              </div>
            </header>

            {doorsCity !== null && (
              <WorldDoors
                stops={stops}
                city={doorsCity}
                haze={
                  (doorsScene.backdrop ?? doorsScene.hero)?.thumbnailUrl ??
                  (backdrop ?? hero)?.thumbnailUrl ??
                  null
                }
                onChoose={setChosen}
                onOpen={openDoor}
              />
            )}
            {doorsCity === null && (
              <section
                id={chapterDomId('discover')}
                className="relative mx-auto max-w-330 px-5 pt-20 sm:px-10"
              >
                <JourneyEmpty icon={<MuseumIcon />} title="Nothing to discover yet">
                  Once your trip has a city, five doors open here onto its museums, historic places,
                  restaurants, cafés and local dishes.
                </JourneyEmpty>
              </section>
            )}

            <div className="jw-chapters relative">
              {children}
              <footer className="relative px-5 pb-28 text-[0.68rem] text-[#8b97ab] sm:px-10 lg:pr-28">
                <p className="mx-auto flex max-w-330 flex-wrap gap-x-4 gap-y-1">
                  <OutLink href={CLOUDS_PHOTO.sourceUrl} className="hover:text-[#F4F7FC]">
                    Clouds: {CLOUDS_PHOTO.credit} · {CLOUDS_PHOTO.license} (cropped, graded)
                  </OutLink>
                  {hero !== null && <Credit label={first?.name ?? 'City'} photo={hero} />}
                  {backdrop !== null && backdrop.id !== hero?.id && (
                    <Credit label="Backdrop" photo={backdrop} />
                  )}
                </p>
              </footer>
            </div>
          </>
        )}
      </div>

      {stage.kind === 'world' && nav}

      {inIntro && (
        <button
          type="button"
          onClick={skip}
          className="jw-glass absolute right-5 bottom-[calc(1.5rem+env(safe-area-inset-bottom))] z-50 rounded-full px-4 py-2 text-xs font-bold text-[#F4F7FC] hover:bg-white/15"
        >
          Skip intro
        </button>
      )}
    </div>
  )
}
