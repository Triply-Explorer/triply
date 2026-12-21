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
  CABIN_PHOTO,
  CABIN_WINDOWS,
  type CabinWindow,
  SHOTS,
  type Shot,
  WINDOW_ROW_Y,
  diveShot,
  forgetIntro,
  introSeen,
  nearShotAt,
  rememberIntro,
  wispTexture,
} from './insideScene.ts'
import './inside.css'

/**
 * The film, step by step (ms from the moment both photos are in). Full: the sky through one
 * window, the camera drawing back into the dark cabin, the cabin lights coming up, the camera
 * moving to the window side, the trip's name. Short (a trip seen in the last 12 h): lights
 * already on, a glide to the windows, the name.
 */
const FULL_STEPS = [
  { at: 0, phase: 'outside' },
  { at: 2600, phase: 'reveal' },
  { at: 4900, phase: 'lights' },
  { at: 7000, phase: 'near' },
  { at: 8600, phase: 'title' },
  { at: 11200, phase: 'done' },
] as const
const SHORT_STEPS = [
  { at: 0, phase: 'lights' },
  { at: 120, phase: 'near' },
  { at: 380, phase: 'title' },
  { at: 2500, phase: 'done' },
] as const
type Phase = (typeof FULL_STEPS)[number]['phase']

const DIVE_MS = 900

const WISPS = wispTexture(17, 2.4)

const pad = (value: number) => String(value).padStart(2, '0')
const VT_NAME = 'inside-window'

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

function Credit({ label, photo, note }: { label: string; photo: StockPhoto; note: string }) {
  return (
    <OutLink href={photo.sourceUrl} className="hover:text-[#F4F7FC]">
      {label}: {photo.credit} · {photo.license} ({note})
    </OutLink>
  )
}

const shotStyle = (shot: Shot) =>
  ({ '--cx': shot.cx, '--cy': shot.cy, '--z': shot.zoom }) as CSSProperties

function viewCaption(view: WindowView | null) {
  if (view === null) return 'Looking outside…'
  return view.kind === 'place' ? view.caption : `${view.caption} · city view`
}

/* ------------------------------------------------------------------ a window */

function WindowSpot({
  city,
  index,
  item,
  active,
  onPreview,
  onOpen,
  ref,
}: {
  city: TripDestination
  index: number
  item: CabinWindow
  active: boolean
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
      className="in-spot"
      style={
        {
          left: `${(item.x - item.w / 2) * 100}%`,
          top: `${(item.y - item.h / 2) * 100}%`,
          width: `${item.w * 100}%`,
          height: `${item.h * 100}%`,
          '--in-i': index,
        } as CSSProperties
      }
    >
      {/* Daylight on the glass edge, brighter when the window is chosen. */}
      <span aria-hidden="true" className="in-spot-rim" />

      {/* A small glass card under the window: its number and category, then what it looks onto. */}
      <span aria-hidden="true" className="in-tag">
        <span className="in-tag-head">
          <span className="in-tag-num">{pad(index + 1)}</span>
          <span className="in-tag-name">{item.title}</span>
        </span>
        <span className="in-tag-body">
          <span className="in-tag-thumb">
            {view !== null && (
              <img
                src={view.src}
                alt=""
                decoding="async"
                data-loaded={loaded === view.src ? '' : undefined}
                onLoad={() => setLoaded(view.src)}
              />
            )}
          </span>
          <span className="in-tag-text">
            <span className="jr-display in-tag-title">
              {item.title} <span className="jr-italic text-[#FFB27A]">&amp; {item.italic}</span>
            </span>
            <span className="in-tag-sub">{viewCaption(view)}</span>
            {count !== null && (
              <span className="in-tag-count">
                {count} in {city.name} · step inside →
              </span>
            )}
          </span>
        </span>
      </span>
    </button>
  )
}

/* ------------------------------------------------------------ category scene */

function CategoryScene({
  city,
  index,
  view: opened,
  onBack,
}: {
  city: TripDestination
  index: number
  view: WindowView | null
  onBack: () => void
}) {
  const item = CABIN_WINDOWS[index]
  // The window may still have been looking for its photo when it was opened: keep looking.
  const live = useWindowView(city, item.category, index).view
  const view = live ?? opened
  return (
    <div className="min-h-svh bg-[#080d19] text-[#F4F7FC]">
      <header className="relative h-[72svh] min-h-105 overflow-hidden">
        <div className="absolute inset-0 bg-[#b9a58e]" style={{ viewTransitionName: VT_NAME }}>
          <div
            className="in-hero-sky absolute inset-0"
            style={{ backgroundImage: `url("${CLOUDS_PHOTO.src}")` }}
          />
          {view !== null && (
            <img
              src={view.src}
              alt=""
              className="in-hero-view absolute inset-0 size-full object-cover"
            />
          )}
        </div>
        <div className="absolute inset-0 bg-linear-to-t from-[#080d19] via-[#080d19]/45 to-[#080d19]/30" />
        <button
          type="button"
          onClick={onBack}
          className="in-glass absolute top-16 left-5 inline-flex h-11 items-center gap-2 rounded-full px-5 text-sm font-bold transition-colors hover:bg-[#F47721] sm:top-8 sm:left-8"
        >
          <span aria-hidden="true">←</span> Back to the cabin
        </button>
        <div className="absolute inset-x-5 bottom-10 sm:inset-x-12 sm:bottom-14">
          <p className="in-rise text-[0.7rem] font-extrabold tracking-[0.3em] text-[#FF9A52] uppercase">
            Window {pad(index + 1)} · {city.name}, {city.country}
          </p>
          <h1
            className="in-rise jr-display mt-3 text-[clamp(2.6rem,8vw,6.5rem)] leading-[0.95] font-semibold"
            style={{ '--in-delay': '120ms' } as CSSProperties}
          >
            {item.title} <span className="jr-italic text-[#FFB27A]">&amp; {item.italic}</span>
          </h1>
          {view !== null && (
            <p
              className="in-rise mt-4 max-w-xl text-sm text-[#C9D3E1]"
              style={{ '--in-delay': '240ms' } as CSSProperties}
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
  | { kind: 'cabin' }
  | { kind: 'dive'; index: number; view: WindowView | null }
  | { kind: 'category'; index: number; view: WindowView | null }
  /** Back from a category: the camera starts in the window it went through. */
  | { kind: 'return'; index: number }

function Cabin({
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
  // A trip whose intro was seen recently gets the short version; reduced motion gets none.
  const [shortIntro] = useState(() => introSeen(tripKey))
  const [stage, setStage] = useState<Stage>(() =>
    reduced ? { kind: 'cabin' } : { kind: 'intro', short: shortIntro },
  )
  const [phase, setPhase] = useState<Phase>(shortIntro ? 'lights' : 'outside')
  const [ready, setReady] = useState(false)
  const [preview, setPreview] = useState<number | null>(null)
  const [selected, setSelected] = useState(0)
  // Back from a category: the labels wait until the camera has drawn back from the glass.
  const [returned, setReturned] = useState(false)
  const rootRef = useRef<HTMLElement>(null)
  const spotRefs = useRef<(HTMLButtonElement | null)[]>([])

  // The film starts once both photos (cabin, sky) are in, or after 5 s with whatever
  // arrived, so it never plays over an empty frame.
  useEffect(() => {
    let pending = 2
    const arrived = () => {
      pending -= 1
      if (pending === 0) setReady(true)
    }
    const images = [CABIN_PHOTO.src, CLOUDS_PHOTO.src].map((src) => {
      const image = new Image()
      image.onload = arrived
      image.onerror = arrived
      image.src = src
      return image
    })
    const timer = window.setTimeout(() => setReady(true), 5000)
    return () => {
      window.clearTimeout(timer)
      for (const image of images) image.onload = image.onerror = null
    }
  }, [])

  const finish = () => {
    rememberIntro(tripKey)
    setPhase('done')
    setStage({ kind: 'cabin' })
  }

  useEffect(() => {
    if (!ready || stage.kind !== 'intro') return
    const steps = stage.short ? SHORT_STEPS : FULL_STEPS
    const timers = steps.slice(1).map(({ at, phase: next }) =>
      window.setTimeout(() => {
        if (next === 'done') {
          rememberIntro(tripKey)
          setPhase('done')
          setStage({ kind: 'cabin' })
        } else setPhase(next)
      }, at),
    )
    return () => {
      for (const timer of timers) window.clearTimeout(timer)
    }
  }, [ready, stage, tripKey])

  // Esc or Enter skips the film.
  useEffect(() => {
    if (stage.kind !== 'intro') return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' || event.key === 'Enter') finish()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  // Back from a category: one frame in the window, then the camera draws back to the wall.
  useEffect(() => {
    if (stage.kind !== 'return') return
    let second = 0
    const first = window.requestAnimationFrame(() => {
      second = window.requestAnimationFrame(() => setStage({ kind: 'cabin' }))
    })
    return () => {
      window.cancelAnimationFrame(first)
      window.cancelAnimationFrame(second)
    }
  }, [stage])

  const open = (index: number, view: WindowView | null) => {
    if (stage.kind !== 'cabin') return
    // Phones: the first tap on a window selects it, the second steps inside.
    if (!desktop && selected !== index) {
      setSelected(index)
      return
    }
    setSelected(index)
    setPreview(index)
    setReturned(false)
    const enter = () =>
      withViewTransition(() => {
        setStage({ kind: 'category', index, view })
        window.scrollTo(0, 0)
      })
    if (reduced) {
      enter()
      return
    }
    // The camera moves in to the glass until only the sky is left, then the city opens.
    setStage({ kind: 'dive', index, view })
    window.setTimeout(enter, DIVE_MS)
  }

  // Desktop: the camera leans a little with the pointer, for depth.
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
        onBack={() => {
          const index = stage.index
          withViewTransition(() => {
            setReturned(true)
            setStage({ kind: 'return', index })
          })
        }}
      />
    )
  }

  const inIntro = stage.kind === 'intro'
  const at = (target: Phase) => {
    const order: Phase[] = ['outside', 'reveal', 'lights', 'near', 'title', 'done']
    return !inIntro || order.indexOf(phase) >= order.indexOf(target)
  }
  const nearShot = desktop ? SHOTS.near : nearShotAt(CABIN_WINDOWS[selected])
  const shot =
    stage.kind === 'dive' || stage.kind === 'return'
      ? diveShot(CABIN_WINDOWS[stage.index])
      : !inIntro
        ? nearShot
        : phase === 'outside'
          ? SHOTS.outside
          : at('near')
            ? nearShot
            : SHOTS.wide
  const shotName =
    stage.kind === 'dive'
      ? 'dive'
      : stage.kind === 'return'
        ? 'instant'
        : inIntro && phase === 'outside'
          ? 'outside'
          : inIntro && !at('near')
            ? 'wide'
            : 'near'
  const interactive = stage.kind === 'cabin' || stage.kind === 'dive'
  const active =
    stage.kind === 'dive' || stage.kind === 'return' ? stage.index : desktop ? preview : selected

  return (
    <main
      ref={rootRef}
      onPointerMove={onPointerMove}
      data-stage={ready || stage.kind !== 'intro' ? stage.kind : 'loading'}
      data-intro={inIntro ? (stage.short ? 'short' : 'full') : undefined}
      data-shot={shotName}
      data-lit={at('lights') ? '' : undefined}
      data-titled={at('title') ? '' : undefined}
      data-returned={returned ? '' : undefined}
      className="in-scene relative h-svh min-h-140 overflow-hidden text-[#F4F7FC]"
      style={{ ...shotStyle(shot), '--wy': WINDOW_ROW_Y } as CSSProperties}
    >
      {/* Outside: the sky beyond the glass, far away, always moving past. */}
      <div
        aria-hidden="true"
        className="in-outside absolute inset-0"
        style={{ viewTransitionName: stage.kind === 'dive' ? VT_NAME : undefined }}
      >
        <div className="in-horizon">
          <div className="in-sky-strip">
            {[0, 1, 2, 3].map((tile) => (
              <div
                key={tile}
                className="in-sky-tile"
                data-mirror={tile % 2 === 1 ? '' : undefined}
                style={{ backgroundImage: `url("${CLOUDS_PHOTO.src}")` }}
              />
            ))}
          </div>
          <div className="in-sky-wisps" style={{ '--tex': WISPS } as CSSProperties} />
        </div>
        <div className="in-outside-grade absolute inset-0" />
      </div>

      {/* Inside: the cabin photograph, its windows cut out, lit by CSS. */}
      <div aria-hidden={!interactive} className="in-camera absolute inset-0">
        <div className="in-rig absolute inset-0">
          <div className="in-sway absolute inset-0">
            <div className="in-plate">
              <div className="in-focus">
                <div className="in-cabin" style={{ maskImage: `url("${CABIN_PHOTO.mask}")` }}>
                  <img
                    src={CABIN_PHOTO.src}
                    alt="A business-class cabin of a wide-body airliner: seats, beds and a row of windows"
                    width={CABIN_PHOTO.width}
                    height={CABIN_PHOTO.height}
                    fetchPriority="high"
                    className="in-photo"
                  />
                  <div className="in-shade" />
                  <div className="in-amber" />
                  {CABIN_WINDOWS.map((item, index) => (
                    <div
                      key={item.category}
                      data-active={active === index ? '' : undefined}
                      className="in-spill"
                      style={{
                        left: `${item.x * 100}%`,
                        top: `${item.y * 100}%`,
                        width: `${item.w * 380}%`,
                      }}
                    />
                  ))}
                </div>
              </div>
              <div
                role="group"
                aria-label="Five windows: museums, historic places, restaurants, cafés, local foods"
                data-shown={interactive ? '' : undefined}
                className="in-spots"
              >
                {CABIN_WINDOWS.map((item, index) => (
                  <WindowSpot
                    key={item.category}
                    ref={(node) => {
                      spotRefs.current[index] = node
                    }}
                    city={city}
                    index={index}
                    item={item}
                    active={active === index}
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

      <div aria-hidden="true" className="in-grade pointer-events-none absolute inset-0" />

      <div className="in-title pointer-events-none absolute inset-x-5 bottom-[calc(9.5rem+env(safe-area-inset-bottom))] md:inset-x-auto md:bottom-[11svh] md:left-[6vw] md:max-w-184">
        <p
          className="in-rise in-glass inline-flex rounded-full px-3.5 py-1.5 text-[0.62rem] font-extrabold tracking-[0.3em] text-[#FFB27A] uppercase"
          style={{ '--in-delay': 'var(--in-t1)' } as CSSProperties}
        >
          Inside the journey · A Triply experience
        </p>
        <h1
          className="in-rise jr-display mt-4 text-[clamp(2.4rem,6vw,5.2rem)] leading-[0.95] font-semibold [text-shadow:0_8px_40px_rgb(4_7_14/0.6)]"
          style={{ '--in-delay': 'var(--in-t2)' } as CSSProperties}
        >
          {tripName}
        </h1>
        <p
          className="in-rise mt-3 text-base text-[#E3E9F2] [text-shadow:0_2px_16px_rgb(4_7_14/0.8)] sm:text-lg"
          style={{ '--in-delay': 'var(--in-t3)' } as CSSProperties}
        >
          <span className="jr-italic text-[#FFB27A]">{city.name}</span>, {city.country}
          {dates !== null && <span className="text-[#C9D3E1]"> · {dates}</span>}
        </p>
      </div>

      {stage.kind === 'intro' && (
        <button
          type="button"
          onClick={finish}
          className="in-glass absolute right-5 bottom-6 z-20 rounded-full px-4 py-2 text-xs font-bold text-[#E3E9F2] hover:text-white"
        >
          Skip intro
        </button>
      )}

      {/* Desktop: a hint. Phones: the five windows as a row of chips, one selected. */}
      <div
        data-shown={interactive ? '' : undefined}
        className="in-dock absolute inset-x-0 bottom-0 z-10 pb-[max(env(safe-area-inset-bottom),1.4rem)]"
      >
        <p className="hidden text-center text-xs font-semibold tracking-wide text-[#E3E9F2]/75 md:block">
          Hover a window to see where it looks · click to step through
        </p>
        <div className="md:hidden">
          <ul className="in-chips flex gap-2 overflow-x-auto px-5 pb-1">
            {CABIN_WINDOWS.map((item, index) => (
              <li key={item.category} className="shrink-0">
                <button
                  type="button"
                  aria-pressed={selected === index}
                  onClick={() => setSelected(index)}
                  className="in-chip in-glass rounded-full px-4 py-2 text-sm font-bold"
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

      <p className="in-credits absolute right-4 bottom-1.5 z-10 hidden text-right text-[0.6rem] text-[#E3E9F2]/55 md:block">
        <Credit label="Cabin" photo={CABIN_PHOTO} note="cropped, graded, windows cut out" /> ·{' '}
        <Credit label="Sky" photo={CLOUDS_PHOTO} note="cropped, graded" />
      </p>
      <p className="in-credits absolute inset-x-0 bottom-1 z-10 truncate px-4 text-center text-[0.55rem] text-[#E3E9F2]/50 md:hidden">
        <OutLink href={CABIN_PHOTO.sourceUrl}>© {CABIN_PHOTO.credit}</OutLink> ·{' '}
        <OutLink href={CLOUDS_PHOTO.sourceUrl}>© {CLOUDS_PHOTO.credit}</OutLink> · CC BY 2.0, edited
      </p>
    </main>
  )
}

/* --------------------------------------------------------------------- page */

/** The prototype page: a city from ?city=slug (any supported city), optional trip name and dates. */
export function InsidePrototype() {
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
    <div className="mj-root in-root min-h-svh bg-[#080d19] font-sans">
      <form
        onSubmit={go}
        className="in-proto fixed top-3 right-3 z-50 flex max-w-[calc(100vw-1.5rem)] items-center gap-1.5 rounded-full bg-[#080d19]/70 py-1 pr-1 pl-3 text-xs text-[#9AAAC0] ring-1 ring-white/10 backdrop-blur-md"
      >
        <span className="hidden font-extrabold tracking-[0.2em] text-[#FF9A52] uppercase sm:inline">
          Prototype
        </span>
        <label className="sr-only" htmlFor="in-city">
          City slug
        </label>
        <input
          id="in-city"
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
        <div className="min-h-svh bg-[#080d19]" />
      ) : (
        <Cabin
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
