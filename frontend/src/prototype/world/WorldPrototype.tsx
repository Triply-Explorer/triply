import {
  type CSSProperties,
  type FormEvent,
  type PointerEvent,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import {
  useInView,
  useMediaQuery,
  useReducedMotion,
  withViewTransition,
} from '../../features/trips/pages/midnightMotion.ts'
import { DiscoverShelf } from '../../features/trips/journey/DiscoverChapter.tsx'
import { OutLink } from '../../features/trips/journey/journeyUi.tsx'
import type { DestinationPhoto } from '../../features/destinations/media.ts'
import type { TripDestination } from '../../features/trips/types.ts'
import {
  CLOUDS_PHOTO,
  type Portal,
  PORTALS,
  type PortalView,
  forgetIntro,
  formatCoordinates,
  formatDates,
  introSeen,
  largeVersion,
  readParams,
  rememberIntro,
  useCity,
  useCityScene,
  usePortalView,
  vapourTexture,
} from './worldData.ts'
import './world.css'

/** The full intro, from the moment the clouds and the city photo are ready (ms). */
const FULL_STEPS = { part: 2600, title: 4500, done: 7400 }
/** A trip seen in the last 12 hours: the clouds simply open. */
const SHORT_STEPS = { part: 60, title: 650, done: 2200 }
/** Longest wait for the photos before the intro plays anyway. */
const READY_TIMEOUT_MS = 6000

const VAPOUR_DEEP = vapourTexture(7, 2.4)
const VAPOUR_MID = vapourTexture(19, 2.9, '0.0022 0.0044')
const VAPOUR_NEAR = vapourTexture(31, 3.6, '0.0016 0.003')
const MIST = vapourTexture(11, 1.9)

const pad = (value: number) => String(value).padStart(2, '0')
const vtName = (portal: Portal) => `w-portal-${portal.category}`

function useTitle(title: string) {
  useEffect(() => {
    document.title = title
  }, [title])
}

function licenceLine(credit: string, license: string | null) {
  return license === null ? credit : `${credit} · ${license}`
}

/** A full-screen photo that falls back to the smaller rendition, then to nothing. */
function SceneImage({
  large,
  small,
  position,
  alt,
  className,
  onSettled,
}: {
  large: string
  small: string
  position: string | null
  alt: string
  className: string
  onSettled?: (ok: boolean) => void
}) {
  const [failed, setFailed] = useState<string[]>([])
  const src = [large, small].find((url) => !failed.includes(url))
  const [loaded, setLoaded] = useState<string | null>(null)
  useEffect(() => {
    if (src === undefined) onSettled?.(false)
  }, [src, onSettled])
  if (src === undefined) return null
  return (
    <img
      src={src}
      alt={alt}
      decoding="async"
      data-loaded={loaded === src ? '' : undefined}
      onLoad={() => {
        setLoaded(src)
        onSettled?.(true)
      }}
      onError={() => setFailed((list) => [...list, src])}
      className={className}
      style={{ objectPosition: position ?? undefined }}
    />
  )
}

/* -------------------------------------------------------------------- a portal */

function PortalDoor({
  city,
  portal,
  index,
  haze,
  onOpen,
}: {
  city: TripDestination
  portal: Portal
  index: number
  /** A small photo of the city, blurred behind the door while its own photo is found. */
  haze: string | null
  onOpen: (index: number, view: PortalView | null) => void
}) {
  const { view, count, failed } = usePortalView(city, portal.category, index)
  const [cell, inView] = useInView<HTMLDivElement>()
  const [loaded, setLoaded] = useState<string | null>(null)
  const [broken, setBroken] = useState<string | null>(null)
  const showImage = view !== null && broken !== view.src

  const lean = (event: PointerEvent<HTMLButtonElement>) => {
    if (event.pointerType !== 'mouse') return
    const box = event.currentTarget.getBoundingClientRect()
    event.currentTarget.style.setProperty(
      '--mx',
      String((event.clientX - box.left) / box.width - 0.5),
    )
    event.currentTarget.style.setProperty(
      '--my',
      String((event.clientY - box.top) / box.height - 0.5),
    )
  }

  const caption =
    view === null
      ? failed
        ? 'Could not reach the listing'
        : 'Finding a photo…'
      : view.kind === 'place'
        ? view.caption
        : `${view.caption} · city view`
  const unit = portal.category === 'food' ? 'dishes' : 'places'

  return (
    <div
      ref={cell}
      data-in={inView ? '' : undefined}
      className={`w-cell w-cell-${index + 1}`}
      style={{ '--i': index } as CSSProperties}
    >
      <button
        type="button"
        onClick={() => onOpen(index, view)}
        onPointerMove={lean}
        onPointerLeave={(event) => {
          event.currentTarget.style.setProperty('--mx', '0')
          event.currentTarget.style.setProperty('--my', '0')
        }}
        aria-label={`${portal.title} in ${city.name}${count === null ? '' : `, ${count} listed`}. Step inside.`}
        className="w-portal"
      >
        <span
          className="w-portal-frame"
          data-loading={view === null || loaded !== view.src ? '' : undefined}
          style={{ viewTransitionName: vtName(portal) }}
        >
          <span aria-hidden="true" className="w-portal-fallback" />
          {haze !== null && (
            <img aria-hidden="true" src={haze} alt="" decoding="async" className="w-portal-haze" />
          )}
          {showImage && (
            <img
              src={view.src}
              alt=""
              decoding="async"
              data-loaded={loaded === view.src ? '' : undefined}
              onLoad={() => setLoaded(view.src)}
              onError={() => setBroken(view.src)}
              className="w-portal-img"
              style={{ objectPosition: view.position ?? undefined }}
            />
          )}
          <span aria-hidden="true" className="w-portal-shade" />
          <span aria-hidden="true" className="w-portal-sweep" />
        </span>

        <span aria-hidden="true" className="w-portal-num">
          {pad(index + 1)}
        </span>
        <span aria-hidden="true" className="w-portal-caption w-glass">
          {caption}
        </span>
        <span className="w-portal-text">
          <span className="w-portal-title jr-display">{portal.title}</span>
          <span className="w-portal-italic jr-italic">{portal.italic}</span>
          <span className="w-portal-meta">
            {count === null ? '' : `${count} ${unit} · `}
            <span className="w-portal-go">Step inside →</span>
          </span>
        </span>
      </button>
      <p className="w-portal-credit">
        {view === null || view.sourceUrl === null ? (
          '\u00a0'
        ) : (
          <OutLink href={view.sourceUrl} className="hover:text-[#F4F7FC]">
            Photo: {licenceLine(view.credit, view.license)}
          </OutLink>
        )}
      </p>
    </div>
  )
}

/* ------------------------------------------------------------ category scene */

function CategoryScene({
  city,
  index,
  opened,
  onBack,
  onSwitch,
}: {
  city: TripDestination
  index: number
  opened: PortalView | null
  onBack: () => void
  onSwitch: (index: number) => void
}) {
  const portal = PORTALS[index]
  // The portal may still have been looking for its photo when it was opened.
  const live = usePortalView(city, portal.category, index).view
  const view = live ?? opened
  useTitle(`${portal.title} · ${city.name} · TRIPLY`)

  return (
    <div className="w-cat min-h-svh bg-[#05080f] text-[#F4F7FC]">
      <header className="relative h-[78svh] min-h-120 overflow-hidden">
        <div
          className="w-cat-frame absolute inset-0"
          style={{ viewTransitionName: vtName(portal) }}
        >
          <span aria-hidden="true" className="w-portal-fallback" />
          {view !== null && (
            <SceneImage
              key={view.large}
              large={view.large}
              small={view.src}
              position={view.position}
              alt=""
              className="w-cat-img"
            />
          )}
        </div>
        <div
          aria-hidden="true"
          className="w-mist w-mist-cat"
          style={{ '--tex': MIST } as CSSProperties}
        />
        <div aria-hidden="true" className="w-cat-grade absolute inset-0" />

        <div className="relative mx-auto flex h-full max-w-330 flex-col justify-between px-5 pt-5 pb-10 sm:px-10 sm:pt-8 md:pb-14">
          <button
            type="button"
            onClick={onBack}
            className="w-glass self-start rounded-full px-4 py-2.5 text-sm font-bold text-[#F4F7FC] hover:bg-white/15"
          >
            <span aria-hidden="true">←</span> Back to {city.name}
          </button>

          <div className="w-cat-title">
            <p className="text-[0.68rem] font-extrabold tracking-[0.34em] text-[#FFB27A] uppercase">
              Door {pad(index + 1)} · {city.name}
            </p>
            <h1 className="jr-display mt-3 text-[clamp(2.8rem,8vw,6.6rem)] leading-[0.92] font-semibold">
              {portal.title}{' '}
              <span className="jr-italic block text-[0.55em] font-normal text-[#FFB27A]">
                {portal.italic}
              </span>
            </h1>
            {view !== null && (
              <p className="w-glass mt-6 inline-flex max-w-full flex-wrap items-center gap-x-2 rounded-full px-4 py-2 text-xs text-[#E3E9F2]">
                <span className="font-bold text-[#F4F7FC]">
                  {view.kind === 'place' ? view.caption : `${view.caption} · city view`}
                </span>
                {view.sourceUrl !== null && (
                  <OutLink href={view.sourceUrl} className="text-[#C9D3E1] hover:text-white">
                    Photo © {licenceLine(view.credit, view.license)}
                  </OutLink>
                )}
              </p>
            )}
          </div>
        </div>
      </header>

      <main className="w-cat-shelf relative mx-auto max-w-330 px-5 pt-10 pb-16 sm:px-10">
        <DiscoverShelf city={city} category={portal.category} />
      </main>

      <nav aria-label="Other doors" className="border-t border-white/10">
        <ul className="mx-auto flex max-w-330 flex-wrap gap-x-10 gap-y-4 px-5 py-10 sm:px-10">
          {PORTALS.map((other, otherIndex) =>
            otherIndex === index ? null : (
              <li key={other.category}>
                <button
                  type="button"
                  onClick={() => onSwitch(otherIndex)}
                  className="group text-left"
                >
                  <span className="block text-[0.62rem] font-extrabold tracking-[0.3em] text-[#FFB27A]/80 uppercase">
                    Door {pad(otherIndex + 1)}
                  </span>
                  <span className="jr-display text-2xl text-[#E3E9F2] transition-colors group-hover:text-white">
                    {other.title}{' '}
                    <span aria-hidden="true" className="text-[#FFB27A]">
                      →
                    </span>
                  </span>
                </button>
              </li>
            ),
          )}
        </ul>
      </nav>
    </div>
  )
}

/* ----------------------------------------------------------------- the world */

type Stage =
  | { kind: 'intro'; short: boolean }
  | { kind: 'world' }
  | { kind: 'category'; index: number; view: PortalView | null }

type Phase = 'veil' | 'part' | 'title'

function Credit({ label, photo }: { label: string; photo: DestinationPhoto }) {
  const text = `${label}: ${licenceLine(photo.photographer, photo.license ?? (photo.provider === 'unsplash' ? 'Unsplash License' : null))}`
  return photo.sourceUrl === null ? (
    <span>{text}</span>
  ) : (
    <OutLink href={photo.sourceUrl} className="hover:text-[#F4F7FC]">
      {text}
    </OutLink>
  )
}

function World({
  slug,
  tripKey,
  tripName,
  dates,
}: {
  slug: string
  tripKey: string
  tripName: string | null
  dates: string | null
}) {
  const reduced = useReducedMotion()
  const desktop = useMediaQuery('(min-width: 768px)')
  const city = useCity(slug)
  const place = city.data
  const scene = useCityScene(place)

  // A trip whose intro was seen recently gets the short version; reduced motion, none.
  const [stage, setStage] = useState<Stage>(() =>
    reduced ? { kind: 'world' } : { kind: 'intro', short: introSeen(tripKey) },
  )
  const [phase, setPhase] = useState<Phase>('veil')
  const [cloudsIn, setCloudsIn] = useState(false)
  const [heroDone, setHeroDone] = useState<string | null>(null)
  const [timedOut, setTimedOut] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const savedScroll = useRef(0)

  const hero = scene.hero
  const heroSrc = hero === null ? null : largeVersion(hero, desktop ? 2400 : 1200)
  const backdrop = scene.backdrop
  const heroReady = scene.settled && (hero === null || heroDone === hero.id)
  const ready = (cloudsIn && heroReady && (place !== null || city.error !== null)) || timedOut

  // The cloud photo, loaded before the intro starts (the vapour layers need nothing).
  useEffect(() => {
    const image = new Image()
    image.onload = image.onerror = () => setCloudsIn(true)
    image.src = CLOUDS_PHOTO.src
    const timer = window.setTimeout(() => setTimedOut(true), READY_TIMEOUT_MS)
    return () => window.clearTimeout(timer)
  }, [])

  // The intro: the clouds hold while the photos load, then part on the city.
  useEffect(() => {
    if (!ready || stage.kind !== 'intro') return
    const steps = stage.short ? SHORT_STEPS : FULL_STEPS
    const timers = [
      window.setTimeout(() => setPhase('part'), steps.part),
      window.setTimeout(() => setPhase('title'), steps.title),
      window.setTimeout(() => {
        rememberIntro(tripKey)
        setStage({ kind: 'world' })
      }, steps.done),
    ]
    return () => timers.forEach((timer) => window.clearTimeout(timer))
  }, [ready, stage, tripKey])

  const skip = () => {
    rememberIntro(tripKey)
    setPhase('title')
    setStage({ kind: 'world' })
  }

  // Esc or Enter skips the intro; the page does not scroll until it is over.
  useEffect(() => {
    if (stage.kind !== 'intro') return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' || event.key === 'Enter') skip()
    }
    document.documentElement.classList.add('w-locked')
    window.addEventListener('keydown', onKey)
    return () => {
      document.documentElement.classList.remove('w-locked')
      window.removeEventListener('keydown', onKey)
    }
  })

  // Scroll depth (0 → 1 over the first screen) drives the city's dimming and the backdrop.
  useEffect(() => {
    if (stage.kind === 'category') return
    let frame = 0
    const update = () => {
      frame = 0
      const depth = Math.min(1, Math.max(0, window.scrollY / window.innerHeight))
      root.current?.style.setProperty('--sp', depth.toFixed(3))
    }
    const onScroll = () => {
      if (frame === 0) frame = window.requestAnimationFrame(update)
    }
    update()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      window.removeEventListener('scroll', onScroll)
      window.cancelAnimationFrame(frame)
    }
  }, [stage.kind])

  // Opening a door starts at the top; coming back returns to the doors.
  useLayoutEffect(() => {
    window.scrollTo(0, stage.kind === 'category' ? 0 : savedScroll.current)
  }, [stage.kind])

  const lean = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== 'mouse' || reduced) return
    root.current?.style.setProperty('--px', (event.clientX / window.innerWidth - 0.5).toFixed(3))
    root.current?.style.setProperty('--py', (event.clientY / window.innerHeight - 0.5).toFixed(3))
  }

  const open = (index: number, view: PortalView | null) => {
    savedScroll.current = window.scrollY
    withViewTransition(() => setStage({ kind: 'category', index, view }))
  }

  useTitle(
    place === null
      ? 'TRIPLY · Beyond the map'
      : `${tripName ?? place.name} · Beyond the map · TRIPLY`,
  )

  if (stage.kind === 'category' && place !== null) {
    return (
      <CategoryScene
        key={stage.index}
        city={place}
        index={stage.index}
        opened={stage.view}
        onBack={() => withViewTransition(() => setStage({ kind: 'world' }))}
        onSwitch={(index) => {
          withViewTransition(() => setStage({ kind: 'category', index, view: null }))
        }}
      />
    )
  }

  const shownPhase: Phase = stage.kind === 'world' ? 'title' : phase
  const cityName = place?.name ?? ''

  return (
    <div
      ref={root}
      onPointerMove={lean}
      data-stage={stage.kind === 'intro' && !ready ? 'loading' : stage.kind}
      data-intro={stage.kind === 'intro' ? (stage.short ? 'short' : 'full') : undefined}
      data-phase={shownPhase}
      className="w-root relative min-h-svh bg-[#05080f] text-[#F4F7FC]"
    >
      {/* The world itself: the city, its air and its light, fixed behind the page. */}
      <div aria-hidden="true" className="w-stage">
        <div className="w-city-wrap">
          <div className="w-city-fallback" style={{ backgroundColor: hero?.color ?? undefined }} />
          {hero !== null && heroSrc !== null && (
            <SceneImage
              key={hero.id}
              large={heroSrc}
              small={hero.url}
              position={hero.position}
              alt=""
              className="w-city"
              onSettled={() => setHeroDone(hero.id)}
            />
          )}
        </div>
        {backdrop !== null && backdrop.id !== hero?.id && (
          <div className="w-back">
            <SceneImage
              key={backdrop.id}
              large={largeVersion(backdrop, desktop ? 1600 : 900)}
              small={backdrop.url}
              position={backdrop.position}
              alt=""
              className="w-back-img"
            />
          </div>
        )}
        <div className="w-mist w-mist-far" style={{ '--tex': MIST } as CSSProperties} />
        <div className="w-mist w-mist-near" style={{ '--tex': VAPOUR_MID } as CSSProperties} />
        <div className="w-light" />
        <div className="w-grade" />
        <div className="w-dim" />
      </div>

      {/* The intro: flying through two cloud decks until they part on the city. */}
      <div aria-hidden="true" className="w-veil">
        <div className="w-veil-base" />
        <div className="w-layer w-layer-deck">
          <div
            className="w-fly w-fly-slow w-photo w-photo-deck"
            style={{ backgroundImage: `url("${CLOUDS_PHOTO.src}")` }}
          />
        </div>
        <div className="w-layer w-layer-left">
          <div
            className="w-fly w-fly-mid w-photo w-photo-bank"
            style={{ backgroundImage: `url("${CLOUDS_PHOTO.src}")` }}
          />
        </div>
        <div className="w-layer w-layer-right">
          <div
            className="w-fly w-fly-mid w-photo w-photo-bank w-photo-mirror"
            style={{ backgroundImage: `url("${CLOUDS_PHOTO.src}")` }}
          />
        </div>
        <div className="w-layer w-layer-vapour">
          <div
            className="w-fly w-fly-slow w-vapour"
            style={{ '--tex': VAPOUR_DEEP } as CSSProperties}
          />
        </div>
        <div className="w-layer w-layer-near-left">
          <div
            className="w-fly w-fly-fast w-vapour w-vapour-near"
            style={{ '--tex': VAPOUR_NEAR } as CSSProperties}
          />
        </div>
        <div className="w-layer w-layer-near-right">
          <div
            className="w-fly w-fly-fast w-vapour w-vapour-near w-photo-mirror"
            style={{ '--tex': VAPOUR_MID } as CSSProperties}
          />
        </div>
        <div className="w-rays" />
        <div className="w-sun" />
      </div>

      <main className="relative z-10">
        <section className="w-hero relative flex min-h-svh flex-col justify-end px-5 pb-[max(env(safe-area-inset-bottom),2.2rem)] sm:px-10 md:pb-[12svh] md:pl-[6vw]">
          <div className="w-title max-w-230">
            <p
              className="w-rise flex items-center gap-3 text-[0.68rem] font-extrabold tracking-[0.36em] text-[#FFB27A] uppercase"
              style={{ '--d': 0 } as CSSProperties}
            >
              <span aria-hidden="true" className="h-px w-10 bg-[#FFB27A]/70" />
              Beyond the map
            </p>
            <h1
              className="w-rise jr-display mt-4 text-[clamp(3rem,8.4vw,7.6rem)] leading-[0.9] font-semibold [text-shadow:0_10px_50px_rgb(4_7_14/0.55)]"
              style={{ '--d': 1 } as CSSProperties}
            >
              {tripName ?? cityName}
            </h1>
            {place !== null && (
              <p
                className="w-rise mt-4 text-lg text-[#E3E9F2] [text-shadow:0_2px_18px_rgb(4_7_14/0.8)] sm:text-xl"
                style={{ '--d': 2 } as CSSProperties}
              >
                <span className="jr-italic text-[#FFB27A]">{place.name}</span>, {place.country}
                {dates !== null && <span className="text-[#C9D3E1]"> · {dates}</span>}
              </p>
            )}
            {city.error !== null && (
              <p className="w-glass mt-6 inline-block rounded-2xl px-4 py-3 text-sm text-[#E3E9F2]">
                This city could not be reached ({city.error.message}). Try another one above.
              </p>
            )}
            {place !== null && (
              <div
                className="w-rise mt-7 flex flex-wrap items-center gap-2.5"
                style={{ '--d': 3 } as CSSProperties}
              >
                <span className="w-glass rounded-full px-3.5 py-1.5 text-xs font-semibold text-[#E3E9F2] tabular-nums">
                  {formatCoordinates(place.latitude, place.longitude)}
                </span>
                <a
                  href="#doors"
                  className="w-glass w-enter rounded-full px-4 py-1.5 text-xs font-bold text-[#F4F7FC]"
                >
                  Five doors into {place.name}
                  <span aria-hidden="true" className="w-enter-arrow">
                    ↓
                  </span>
                </a>
              </div>
            )}
          </div>
        </section>

        {place !== null && (
          <section id="doors" className="w-doors relative px-5 pt-[14svh] pb-24 sm:px-10">
            <div className="mx-auto max-w-330">
              <header className="mb-[8svh] grid gap-6 md:grid-cols-12 md:items-end">
                <div className="md:col-span-7">
                  <p className="text-[0.68rem] font-extrabold tracking-[0.36em] text-[#FFB27A] uppercase">
                    Five doors into
                  </p>
                  <h2 className="jr-display mt-3 text-[clamp(2.4rem,5.6vw,4.8rem)] leading-[0.95] font-semibold">
                    {place.name},{' '}
                    <span className="jr-italic font-normal text-[#FFB27A]">beyond the map</span>
                  </h2>
                </div>
                <p className="max-w-md text-[0.95rem] leading-relaxed text-[#C9D3E1] md:col-span-4 md:col-start-9">
                  Each door opens onto the places listed for {place.name}: its museums, old stones,
                  tables, cafés and dishes. Step through one to see them.
                </p>
              </header>

              <div className="w-portals">
                {PORTALS.map((portal, index) => (
                  <PortalDoor
                    key={`${place.cityId}-${portal.category}`}
                    city={place}
                    portal={portal}
                    index={index}
                    haze={(backdrop ?? hero)?.thumbnailUrl ?? null}
                    onOpen={open}
                  />
                ))}
              </div>
            </div>
          </section>
        )}

        <footer className="relative px-5 pt-6 pb-10 text-[0.68rem] text-[#8b97ab] sm:px-10">
          <p className="mx-auto flex max-w-330 flex-wrap gap-x-4 gap-y-1">
            <OutLink href={CLOUDS_PHOTO.sourceUrl} className="hover:text-[#F4F7FC]">
              Clouds: {CLOUDS_PHOTO.credit} · {CLOUDS_PHOTO.license} (cropped, graded)
            </OutLink>
            {hero !== null && <Credit label="City" photo={hero} />}
            {backdrop !== null && backdrop.id !== hero?.id && (
              <Credit label="Backdrop" photo={backdrop} />
            )}
          </p>
        </footer>
      </main>

      {stage.kind === 'intro' && (
        <button
          type="button"
          onClick={skip}
          className="w-glass fixed right-5 bottom-6 z-50 rounded-full px-4 py-2 text-xs font-bold text-[#F4F7FC] hover:bg-white/15"
        >
          Skip intro
        </button>
      )}
    </div>
  )
}

/* ------------------------------------------------------------------ the page */

export function WorldPrototype() {
  const [params] = useState(readParams)
  const [draft, setDraft] = useState(params.city)
  const [run, setRun] = useState(0)
  const dates = formatDates(params.start, params.end)
  const tripKey = `${params.city}|${params.name ?? ''}`

  const fly = (event: FormEvent) => {
    event.preventDefault()
    const next = new URLSearchParams(window.location.search)
    next.set('city', draft.trim().toLowerCase() || 'istanbul')
    window.location.search = next.toString()
  }

  return (
    <>
      <World key={run} slug={params.city} tripKey={tripKey} tripName={params.name} dates={dates} />
      <form
        onSubmit={fly}
        className="w-glass fixed top-4 right-4 z-60 flex items-center gap-1.5 rounded-full py-1 pr-1 pl-3 text-xs"
      >
        <span className="font-extrabold tracking-[0.2em] text-[#FFB27A] uppercase">Proto</span>
        <label className="sr-only" htmlFor="w-city">
          City
        </label>
        <input
          id="w-city"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          className="hidden w-24 rounded-full bg-white/10 px-2.5 py-1 text-[#F4F7FC] outline-none placeholder:text-[#8b97ab] focus:bg-white/15 sm:block"
          placeholder="city slug"
        />
        <button
          type="submit"
          className="hidden rounded-full px-2.5 py-1 font-bold text-[#F4F7FC] hover:bg-white/15 sm:block"
        >
          Fly
        </button>
        <button
          type="button"
          onClick={() => {
            forgetIntro(tripKey)
            window.scrollTo(0, 0)
            setRun((value) => value + 1)
          }}
          className="rounded-full bg-[#FF9A52] px-3 py-1 font-bold text-[#140b05] hover:bg-[#FFB27A]"
        >
          Replay intro
        </button>
      </form>
    </>
  )
}
