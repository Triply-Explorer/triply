import {
  type CSSProperties,
  type FormEvent,
  type PointerEvent,
  type Ref,
  useEffect,
  useRef,
  useState,
} from 'react'
import {
  useMediaQuery,
  useReducedMotion,
  withViewTransition,
} from '../../features/trips/pages/midnightMotion.ts'
import { DiscoverShelf } from '../../features/trips/journey/DiscoverChapter.tsx'
import { OutLink } from '../../features/trips/journey/journeyUi.tsx'
import type { TripDestination } from '../../features/trips/types.ts'
import {
  CLOUDS_PHOTO,
  type StockPhoto,
  type WindowView,
  useCity,
  useWindowView,
} from '../cabin/cabinViews.ts'
import {
  PLANE_PHOTO,
  SHOTS,
  SKY_WINDOWS,
  type Shot,
  type SkyWindow,
  diveShot,
  forgetIntro,
  introSeen,
  rememberIntro,
  wispTexture,
} from './skyScene.ts'
import './sky.css'

const FULL_INTRO_MS = 5200
const SHORT_INTRO_MS = 1300
/** When the camera starts its push from the whole aircraft to the windows (full intro). */
const PUSH_AT_MS = 1100
const DIVE_MS = 720

const WISPS_NEAR = wispTexture(11, 2.1)
const WISPS_FAR = wispTexture(4, 1.6)
const WISPS_DENSE = wispTexture(23, 3.2)

const pad = (value: number) => String(value).padStart(2, '0')
const vtName = (category: string) => `sky-window-${category}`

function readParams() {
  const params = new URLSearchParams(window.location.search)
  return {
    city: params.get('city')?.trim() || 'istanbul',
    name: params.get('name')?.trim() || null,
    start: params.get('start'),
    end: params.get('end'),
  }
}

function formatDates(start: string | null, end: string | null): string | null {
  const parse = (value: string | null) => {
    if (value === null || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null
    const date = new Date(`${value}T00:00:00`)
    return Number.isNaN(date.getTime()) ? null : date
  }
  const from = parse(start)
  const to = parse(end)
  if (from === null) return null
  const format = new Intl.DateTimeFormat('en', { day: 'numeric', month: 'long', year: 'numeric' })
  return to === null ? format.format(from) : format.formatRange(from, to)
}

function Credit({ label, photo, note }: { label: string; photo: StockPhoto; note?: string }) {
  return (
    <OutLink href={photo.sourceUrl} className="hover:text-[#F4F7FC]">
      {label}: {photo.credit} · {photo.license}
      {note !== undefined && ` (${note})`}
    </OutLink>
  )
}

const shotStyle = (shot: Shot) =>
  ({ '--cx': shot.cx, '--cy': shot.cy, '--z': shot.zoom }) as CSSProperties

/* ------------------------------------------------------------------ a window */

function WindowSpot({
  city,
  index,
  item,
  active,
  diving,
  onPreview,
  onOpen,
  ref,
}: {
  city: TripDestination
  index: number
  item: SkyWindow
  active: boolean
  diving: boolean
  onPreview: (index: number | null) => void
  onOpen: (index: number, view: WindowView | null) => void
  ref: Ref<HTMLButtonElement>
}) {
  const { view, count } = useWindowView(city, item.category, index)
  const [loaded, setLoaded] = useState<string | null>(null)

  return (
    <button
      ref={ref}
      type="button"
      data-active={active ? '' : undefined}
      onPointerEnter={(event) => event.pointerType === 'mouse' && onPreview(index)}
      onPointerLeave={(event) => event.pointerType === 'mouse' && onPreview(null)}
      onFocus={() => onPreview(index)}
      onClick={() => onOpen(index, view)}
      aria-label={`Window ${index + 1}: ${item.title} in ${city.name}${count === null ? '' : `, ${count} listed`}. Look through.`}
      className="sky-spot"
      style={
        {
          left: `${item.x * 100}%`,
          top: `${item.y * 100}%`,
          '--sky-i': index,
        } as CSSProperties
      }
    >
      <span aria-hidden="true" className="sky-ring" />

      {/* The window, magnified out of the fuselage: the city on the other side of the glass. */}
      <span aria-hidden="true" className="sky-lens">
        <span
          className="sky-lens-glass"
          style={{ viewTransitionName: diving && active ? vtName(item.category) : undefined }}
        >
          <span
            className="sky-lens-sky"
            style={{ backgroundImage: `url("${CLOUDS_PHOTO.src}")` }}
          />
          {view !== null && (
            <img
              src={view.src}
              alt=""
              decoding="async"
              data-loaded={loaded === view.src ? '' : undefined}
              onLoad={() => setLoaded(view.src)}
              className="sky-lens-view"
            />
          )}
          <span className="sky-lens-sheen" />
        </span>
        <span className="sky-lens-caption">
          <span className="sky-lens-title">{item.title}</span>
          <span className="sky-lens-sub">
            {view === null
              ? 'Looking outside…'
              : view.kind === 'place'
                ? view.caption
                : `${view.caption} · city view`}
          </span>
        </span>
      </span>

      <span aria-hidden="true" className="sky-label">
        <span className="sky-label-num">{pad(index + 1)}</span>
        <span className="sky-label-name">{item.title}</span>
      </span>
    </button>
  )
}

/* ------------------------------------------------------------ category scene */

function CategoryScene({
  city,
  index,
  view,
  onBack,
}: {
  city: TripDestination
  index: number
  view: WindowView | null
  onBack: () => void
}) {
  const item = SKY_WINDOWS[index]
  return (
    <div className="min-h-svh bg-[#080d19] text-[#F4F7FC]">
      <header className="relative h-[72svh] min-h-105 overflow-hidden">
        <div
          className="absolute inset-0 bg-[#9fb8d6]"
          style={{ viewTransitionName: vtName(item.category) }}
        >
          <div
            className="sky-hero-sky absolute inset-0"
            style={{ backgroundImage: `url("${CLOUDS_PHOTO.src}")` }}
          />
          {view !== null && (
            <img src={view.src} alt="" className="absolute inset-0 size-full object-cover" />
          )}
        </div>
        {/* Passing through the glass: a flash of reflected light that clears. */}
        <div aria-hidden="true" className="sky-glass-pass pointer-events-none absolute inset-0" />
        <div className="absolute inset-0 bg-linear-to-t from-[#080d19] via-[#080d19]/45 to-[#080d19]/30" />
        <button
          type="button"
          onClick={onBack}
          className="absolute top-16 left-5 inline-flex h-11 items-center gap-2 rounded-full bg-[#080d19]/55 px-5 text-sm font-bold ring-1 ring-white/15 backdrop-blur-md transition-colors hover:bg-[#F47721] hover:ring-[#F47721] sm:top-8 sm:left-8"
        >
          <span aria-hidden="true">←</span> Back above the clouds
        </button>
        <div className="absolute inset-x-5 bottom-10 sm:inset-x-12 sm:bottom-14">
          <p className="sky-rise text-[0.7rem] font-extrabold tracking-[0.3em] text-[#FF9A52] uppercase">
            Window {pad(index + 1)} · {city.name}, {city.country}
          </p>
          <h1
            className="sky-rise jr-display mt-3 text-[clamp(2.6rem,8vw,6.5rem)] leading-[0.95] font-semibold"
            style={{ '--sky-delay': '120ms' } as CSSProperties}
          >
            {item.title} <span className="jr-italic text-[#FFB27A]">&amp; {item.italic}</span>
          </h1>
          {view !== null && (
            <p
              className="sky-rise mt-4 max-w-xl text-sm text-[#C9D3E1]"
              style={{ '--sky-delay': '240ms' } as CSSProperties}
            >
              {view.kind === 'place'
                ? `Through the window: ${view.caption}.`
                : `Through the window: ${city.name}.`}{' '}
              {view.sourceUrl !== null ? (
                <OutLink
                  href={view.sourceUrl}
                  className="text-[#9AAAC0] underline decoration-white/20 hover:text-[#F4F7FC]"
                >
                  Photo © {view.credit}
                  {view.license !== null && ` · ${view.license}`}
                </OutLink>
              ) : (
                <span className="text-[#9AAAC0]">Photo © {view.credit}</span>
              )}
            </p>
          )}
        </div>
      </header>
      <div className="mx-auto max-w-7xl px-5 pt-6 pb-24 sm:px-10">
        <DiscoverShelf city={city} category={item.category} />
      </div>
    </div>
  )
}

/* -------------------------------------------------------------------- scene */

type Stage =
  | { kind: 'intro'; short: boolean }
  | { kind: 'sky' }
  | { kind: 'dive'; index: number; view: WindowView | null }
  | { kind: 'category'; index: number; view: WindowView | null }

function Sky({
  city,
  tripKey,
  tripName,
  dates,
}: {
  city: TripDestination
  tripKey: string
  tripName: string
  dates: string | null
}) {
  const reduced = useReducedMotion()
  const desktop = useMediaQuery('(min-width: 768px)')
  // A trip whose intro was seen recently (or reduced motion) gets the short version.
  const [shortIntro] = useState(() => reduced || introSeen(tripKey))
  const [stage, setStage] = useState<Stage>({ kind: 'intro', short: shortIntro })
  const [ready, setReady] = useState(false)
  const [pushed, setPushed] = useState(shortIntro)
  const [preview, setPreview] = useState<number | null>(null)
  const [selected, setSelected] = useState(0)
  const rootRef = useRef<HTMLElement>(null)
  const spotRefs = useRef<(HTMLButtonElement | null)[]>([])

  // The intro starts once both photos (aircraft, cloud bank) are in, or after 4 s with
  // whatever arrived, so it never plays over an empty frame.
  useEffect(() => {
    let pending = 2
    const arrived = () => {
      pending -= 1
      if (pending === 0) setReady(true)
    }
    const images = [PLANE_PHOTO.src, CLOUDS_PHOTO.src].map((src) => {
      const image = new Image()
      image.onload = arrived
      image.onerror = arrived
      image.src = src
      return image
    })
    const timer = window.setTimeout(() => setReady(true), 4000)
    return () => {
      window.clearTimeout(timer)
      for (const image of images) image.onload = image.onerror = null
    }
  }, [])

  useEffect(() => {
    if (!ready || stage.kind !== 'intro') return
    const push = stage.short ? null : window.setTimeout(() => setPushed(true), PUSH_AT_MS)
    const done = window.setTimeout(
      () => {
        rememberIntro(tripKey)
        setPushed(true)
        setStage({ kind: 'sky' })
      },
      stage.short ? (reduced ? 200 : SHORT_INTRO_MS) : FULL_INTRO_MS,
    )
    return () => {
      if (push !== null) window.clearTimeout(push)
      window.clearTimeout(done)
    }
  }, [ready, stage, tripKey, reduced])

  const skip = () => {
    rememberIntro(tripKey)
    setPushed(true)
    setStage({ kind: 'sky' })
  }

  // Esc or Enter skips the intro.
  useEffect(() => {
    if (stage.kind !== 'intro') return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' || event.key === 'Enter') skip()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const open = (index: number, view: WindowView | null) => {
    if (stage.kind !== 'sky') return
    // Phones: the first tap on a window selects it, the second steps inside.
    if (!desktop && selected !== index) {
      setSelected(index)
      return
    }
    setSelected(index)
    setPreview(index)
    const enter = () =>
      withViewTransition(() => {
        setStage({ kind: 'category', index, view })
        window.scrollTo(0, 0)
      })
    if (reduced) {
      enter()
      return
    }
    // The camera flies at the window first, then the glass opens into the category.
    setStage({ kind: 'dive', index, view })
    window.setTimeout(enter, DIVE_MS)
  }

  // Desktop: the layers follow the pointer a little, for depth.
  const onPointerMove = (event: PointerEvent) => {
    if (!desktop || reduced || event.pointerType !== 'mouse') return
    const root = rootRef.current
    if (root === null) return
    root.style.setProperty('--px', ((event.clientX / window.innerWidth) * 2 - 1).toFixed(3))
    root.style.setProperty('--py', ((event.clientY / window.innerHeight) * 2 - 1).toFixed(3))
  }

  if (stage.kind === 'category') {
    return (
      <CategoryScene
        city={city}
        index={stage.index}
        view={stage.view}
        onBack={() => withViewTransition(() => setStage({ kind: 'sky' }))}
      />
    )
  }

  const shot =
    stage.kind === 'dive'
      ? diveShot(SKY_WINDOWS[stage.index])
      : !pushed
        ? SHOTS.wide
        : desktop
          ? SHOTS.fuselage
          : // Phones: the camera slides along the fuselage to the chosen window.
            { ...SHOTS.fuselage, cx: SKY_WINDOWS[selected].x }
  const interactive = stage.kind === 'sky' || stage.kind === 'dive'
  const active = stage.kind === 'dive' ? stage.index : desktop ? preview : selected

  return (
    <main
      ref={rootRef}
      onPointerMove={onPointerMove}
      data-stage={ready ? stage.kind : 'loading'}
      data-intro={stage.kind === 'intro' ? (stage.short ? 'short' : 'full') : undefined}
      className="sky-scene relative h-svh min-h-140 overflow-hidden text-[#F4F7FC]"
    >
      {/* The camera, flying alongside the aircraft. */}
      <div aria-hidden={!interactive} className="sky-camera absolute inset-0">
        <div className="sky-rig absolute inset-0">
          <div className="sky-float absolute inset-0">
            <div className="sky-plate" style={shotStyle(shot)}>
              <img
                src={PLANE_PHOTO.src}
                alt="A wide-body airliner flying above a sea of clouds"
                width={PLANE_PHOTO.width}
                height={PLANE_PHOTO.height}
                fetchPriority="high"
                className="sky-plate-photo"
              />
              <div
                role="group"
                aria-label="Five windows: museums, historic places, restaurants, cafés, local foods"
                data-shown={interactive ? '' : undefined}
                className="sky-spots"
              >
                {SKY_WINDOWS.map((item, index) => (
                  <WindowSpot
                    key={item.category}
                    ref={(node) => {
                      spotRefs.current[index] = node
                    }}
                    city={city}
                    index={index}
                    item={item}
                    active={active === index}
                    diving={stage.kind === 'dive'}
                    onPreview={(next) => {
                      setPreview(next)
                      // Phones select by tapping (a tap also focuses): only desktop follows focus.
                      if (next !== null && desktop) setSelected(next)
                    }}
                    onOpen={open}
                  />
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Air between the camera and the aircraft: wisps at two depths, moving past. */}
      <div
        aria-hidden="true"
        className="sky-wisps sky-wisps-far"
        style={{ '--tex': WISPS_FAR } as CSSProperties}
      />
      <div
        aria-hidden="true"
        className="sky-wisps sky-wisps-near"
        style={{ '--tex': WISPS_NEAR } as CSSProperties}
      />
      <div aria-hidden="true" className="sky-grade pointer-events-none absolute inset-0" />

      {/* The intro: flying out of a cloud bank. */}
      <div aria-hidden="true" className="sky-whiteout pointer-events-none absolute inset-0">
        <div
          className="sky-whiteout-photo absolute inset-0"
          style={{ backgroundImage: `url("${CLOUDS_PHOTO.src}")` }}
        />
        <div
          className="sky-whiteout-mist absolute inset-0"
          style={{ backgroundImage: WISPS_DENSE }}
        />
      </div>

      <div className="sky-title pointer-events-none absolute inset-x-5 top-[9svh] md:inset-x-auto md:top-[11svh] md:left-[6vw] md:max-w-184">
        <p
          className="sky-rise text-[0.68rem] font-extrabold tracking-[0.34em] text-[#FF9A52] uppercase"
          style={{ '--sky-delay': 'var(--sky-t1)' } as CSSProperties}
        >
          Journey above the clouds
        </p>
        <h1
          className="sky-rise jr-display mt-3 text-[clamp(2.4rem,6vw,5.2rem)] leading-[0.95] font-semibold [text-shadow:0_8px_40px_rgb(4_7_14/0.55)]"
          style={{ '--sky-delay': 'var(--sky-t2)' } as CSSProperties}
        >
          {tripName}
        </h1>
        <p
          className="sky-rise mt-3 text-base text-[#E3E9F2] [text-shadow:0_2px_16px_rgb(4_7_14/0.7)] sm:text-lg"
          style={{ '--sky-delay': 'var(--sky-t3)' } as CSSProperties}
        >
          <span className="jr-italic text-[#FFB27A]">{city.name}</span>, {city.country}
          {dates !== null && <span className="text-[#C9D3E1]"> · {dates}</span>}
        </p>
      </div>

      {stage.kind === 'intro' && (
        <button
          type="button"
          onClick={skip}
          className="absolute right-5 bottom-6 z-20 rounded-full bg-[#080d19]/45 px-4 py-2 text-xs font-bold text-[#E3E9F2] ring-1 ring-white/20 backdrop-blur-md hover:text-white"
        >
          Skip intro
        </button>
      )}

      {/* Desktop: a hint. Phones: the five windows as a row of chips, one selected. */}
      <div
        data-shown={interactive ? '' : undefined}
        className="sky-dock absolute inset-x-0 bottom-0 z-10 pb-[max(env(safe-area-inset-bottom),1.4rem)]"
      >
        <p className="hidden text-center text-xs font-semibold tracking-wide text-[#E3E9F2]/80 md:block">
          Hover a window to look through it · click to step inside
        </p>
        <div className="md:hidden">
          <ul className="sky-chips flex gap-2 overflow-x-auto px-5 pb-1">
            {SKY_WINDOWS.map((item, index) => (
              <li key={item.category} className="shrink-0">
                <button
                  type="button"
                  aria-pressed={selected === index}
                  onClick={() => setSelected(index)}
                  className="sky-chip rounded-full px-4 py-2 text-sm font-bold"
                >
                  <span className="mr-1.5 text-[0.65rem] text-[#FF9A52] tabular-nums">
                    {pad(index + 1)}
                  </span>
                  {item.title}
                </button>
              </li>
            ))}
          </ul>
          <div className="mt-3 px-5">
            <button
              type="button"
              onClick={() => spotRefs.current[selected]?.click()}
              className="flex h-12 w-full items-center justify-center gap-2 rounded-full bg-[#F47721] text-sm font-extrabold text-white shadow-[0_12px_30px_-10px_rgb(244_119_33/0.8)]"
            >
              Look through window {pad(selected + 1)} <span aria-hidden="true">→</span>
            </button>
          </div>
        </div>
      </div>

      <p className="sky-credits absolute right-4 bottom-1.5 z-10 hidden text-right text-[0.6rem] text-[#E3E9F2]/60 md:block">
        <Credit label="Aircraft" photo={PLANE_PHOTO} note="cropped, graded" /> ·{' '}
        <Credit label="Clouds" photo={CLOUDS_PHOTO} note="cropped" />
      </p>
      <p className="sky-credits absolute inset-x-0 bottom-1 z-10 truncate px-4 text-center text-[0.55rem] text-[#E3E9F2]/55 md:hidden">
        <OutLink href={PLANE_PHOTO.sourceUrl}>© {PLANE_PHOTO.credit}</OutLink> ·{' '}
        <OutLink href={CLOUDS_PHOTO.sourceUrl}>© {CLOUDS_PHOTO.credit}</OutLink> · CC BY 2.0,
        cropped
      </p>
    </main>
  )
}

/* --------------------------------------------------------------------- page */

/** The prototype page: a city from ?city=slug (any supported city), optional trip name and dates. */
export function SkyPrototype() {
  const [params] = useState(readParams)
  const city = useCity(params.city)
  const [draft, setDraft] = useState(params.city)
  const tripKey = `${params.city}|${params.name ?? ''}`

  const go = (event: FormEvent) => {
    event.preventDefault()
    const next = new URLSearchParams(window.location.search)
    next.set('city', draft.trim().toLowerCase())
    window.location.search = next.toString()
  }

  const replay = () => {
    forgetIntro(tripKey)
    window.location.reload()
  }

  return (
    <div className="mj-root sky-root min-h-svh bg-[#080d19] font-sans">
      <form
        onSubmit={go}
        className="sky-proto fixed top-3 right-3 z-50 flex max-w-[calc(100vw-1.5rem)] items-center gap-1.5 rounded-full bg-[#080d19]/70 py-1 pr-1 pl-3 text-xs text-[#9AAAC0] ring-1 ring-white/10 backdrop-blur-md"
      >
        <span className="hidden font-extrabold tracking-[0.2em] text-[#FF9A52] uppercase sm:inline">
          Prototype
        </span>
        <label className="sr-only" htmlFor="sky-city">
          City slug
        </label>
        <input
          id="sky-city"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          className="w-24 min-w-0 rounded-full bg-white/8 px-3 py-1.5 text-[#F4F7FC] outline-none focus:ring-1 focus:ring-[#F47721]"
        />
        <button
          type="submit"
          className="rounded-full bg-[#F47721] px-3 py-1.5 font-bold text-white"
        >
          Fly
        </button>
        <button
          type="button"
          onClick={replay}
          className="rounded-full px-2.5 py-1.5 font-bold text-[#C9D3E1] hover:text-white"
        >
          Replay intro
        </button>
      </form>

      {city.error !== null ? (
        <p className="grid min-h-svh place-items-center px-6 text-center text-[#C9D3E1]">
          “{params.city}” is not a city TRIPLY knows. Try another slug, such as paris or rome.
        </p>
      ) : city.data === null ? (
        <div className="min-h-svh bg-[#9fb3c9]" />
      ) : (
        <Sky
          key={city.data.id}
          city={city.data}
          tripKey={tripKey}
          tripName={params.name ?? city.data.name}
          dates={formatDates(params.start, params.end)}
        />
      )}
    </div>
  )
}
