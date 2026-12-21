import { type CSSProperties, type FormEvent, useEffect, useRef, useState } from 'react'
import {
  useMediaQuery,
  useReducedMotion,
  withViewTransition,
} from '../../features/trips/pages/midnightMotion.ts'
import { DiscoverShelf } from '../../features/trips/journey/DiscoverChapter.tsx'
import { OutLink } from '../../features/trips/journey/journeyUi.tsx'
import type { TripDestination } from '../../features/trips/types.ts'
import {
  CABIN_PHOTO,
  CLOUDS_PHOTO,
  type StockPhoto,
  type WindowCategory,
  type WindowView,
  useCity,
  useWindowView,
} from './cabinViews.ts'
import './cabin.css'

const WINDOWS: { category: WindowCategory; title: string; italic: string }[] = [
  { category: 'museum', title: 'Museums', italic: 'collections' },
  { category: 'historic', title: 'Historic Places', italic: 'monuments' },
  { category: 'restaurant', title: 'Restaurants', italic: 'tables' },
  { category: 'cafe', title: 'Cafés', italic: 'slow afternoons' },
  { category: 'food', title: 'Local Foods', italic: 'flavours' },
]

const OPENING_MS = 3800
const vtName = (category: WindowCategory) => `cabin-window-${category}`
const pad = (value: number) => String(value).padStart(2, '0')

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

function Credit({ label, photo }: { label: string; photo: StockPhoto }) {
  return (
    <OutLink href={photo.sourceUrl} className="hover:text-[#F4F7FC]">
      {label}: {photo.credit} · {photo.license}
    </OutLink>
  )
}

/* -------------------------------------------------------------------- window */

function CabinWindow({
  city,
  index,
  item,
  open,
  onOpen,
}: {
  city: TripDestination
  index: number
  item: (typeof WINDOWS)[number]
  open: boolean
  onOpen: (category: WindowCategory, view: WindowView | null) => void
}) {
  const { view, count } = useWindowView(city, item.category, index)
  const [loaded, setLoaded] = useState<string | null>(null)

  return (
    <li
      data-index={index}
      className="relative flex shrink-0 flex-col items-center"
      style={{ '--cw-i': index } as CSSProperties}
    >
      <button
        type="button"
        data-open={open ? '' : undefined}
        onClick={() => onOpen(item.category, view)}
        aria-label={`${item.title} in ${city.name}${count === null ? '' : `, ${count} listed`}. Open.`}
        className="cw-window relative block cursor-pointer"
      >
        <span aria-hidden="true" className="cw-bezel absolute inset-0" />
        <span aria-hidden="true" className="cw-recess">
          <span className="cw-glass" style={{ viewTransitionName: vtName(item.category) }}>
            <span className="cw-sky" style={{ backgroundImage: `url("${CLOUDS_PHOTO.src}")` }} />
            {view !== null && (
              <img
                src={view.src}
                alt=""
                decoding="async"
                data-loaded={loaded === view.src ? '' : undefined}
                onLoad={() => setLoaded(view.src)}
                className="cw-view absolute inset-0 size-full object-cover"
              />
            )}
            <span
              className="cw-wisps absolute inset-0"
              style={{ backgroundImage: `url("${CLOUDS_PHOTO.src}")` }}
            />
            <span className="cw-reflection absolute inset-0" />
          </span>
          <span className="cw-shade" />
        </span>
      </button>
      <span
        aria-hidden="true"
        className="cw-spill pointer-events-none absolute top-full left-1/2 h-28 w-[160%] -translate-x-1/2"
      />

      <div className="mt-6 w-[calc(var(--cw-w)+var(--cw-gap)*0.8)] text-center">
        <p className="text-[0.62rem] font-extrabold tracking-[0.3em] text-[#FF9A52] uppercase">
          Window {pad(index + 1)}
        </p>
        <p className="jr-display mt-1 text-[1.35rem] leading-tight font-semibold text-[#F4F7FC] md:text-[1.5rem]">
          {item.title}
        </p>
        <p className="mt-1 truncate text-xs text-[#9AAAC0]">
          {view === null
            ? 'Looking outside…'
            : view.kind === 'place'
              ? view.caption
              : `${view.caption} · city view`}
        </p>
        {count !== null && (
          <p className="mt-0.5 text-[0.68rem] font-semibold text-[#9AAAC0]/70 tabular-nums">
            {count === 0
              ? 'None listed yet'
              : `${count} ${item.category === 'food' ? 'dishes' : 'nearby'}`}
          </p>
        )}
      </div>
    </li>
  )
}

/** The side wall with the five windows; on phones a swipeable row with one window open. */
function WindowWall({
  city,
  shown,
  onOpen,
}: {
  city: TripDestination
  shown: boolean
  onOpen: (category: WindowCategory, view: WindowView | null) => void
}) {
  const desktop = useMediaQuery('(min-width: 768px)')
  const rowRef = useRef<HTMLUListElement>(null)
  const [centred, setCentred] = useState(0)

  // Phones have no hover: the window in the middle of the row opens its blind.
  useEffect(() => {
    const row = rowRef.current
    if (row === null || desktop) return
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setCentred(Number((entry.target as HTMLElement).dataset.index))
          }
        }
      },
      { root: row, threshold: 0.75 },
    )
    for (const child of Array.from(row.children)) observer.observe(child)
    return () => observer.disconnect()
  }, [desktop])

  return (
    <section
      aria-label="Cabin windows"
      data-shown={shown ? '' : undefined}
      className="cw-wall absolute inset-x-0 bottom-0 h-[60svh] md:h-[58svh]"
    >
      <div aria-hidden="true" className="cw-seams pointer-events-none absolute inset-0" />
      <ul
        ref={rowRef}
        className="cw-row relative flex h-full items-start gap-[var(--cw-gap)] overflow-x-auto pt-[7svh] md:justify-center md:overflow-visible"
      >
        {WINDOWS.map((item, index) => (
          <CabinWindow
            key={item.category}
            city={city}
            index={index}
            item={item}
            open={!desktop && centred === index}
            onOpen={onOpen}
          />
        ))}
      </ul>
    </section>
  )
}

/* ------------------------------------------------------------ category scene */

function CategoryScene({
  city,
  category,
  view,
  onBack,
}: {
  city: TripDestination
  category: WindowCategory
  view: WindowView | null
  onBack: () => void
}) {
  const item = WINDOWS.find((entry) => entry.category === category) ?? WINDOWS[0]
  const index = WINDOWS.indexOf(item)
  return (
    <div className="min-h-svh bg-[#080d19] text-[#F4F7FC]">
      <header className="relative h-[72svh] min-h-[420px] overflow-hidden">
        <div
          className="absolute inset-0 bg-[#9fb8d6]"
          style={{ viewTransitionName: vtName(category) }}
        >
          <div
            className="absolute inset-0 bg-cover bg-[center_30%]"
            style={{ backgroundImage: `url("${CLOUDS_PHOTO.src}")` }}
          />
          {view !== null && (
            <img src={view.src} alt="" className="absolute inset-0 size-full object-cover" />
          )}
        </div>
        <div className="absolute inset-0 bg-gradient-to-t from-[#080d19] via-[#080d19]/45 to-[#080d19]/30" />
        <button
          type="button"
          onClick={onBack}
          className="absolute top-5 left-5 inline-flex h-11 items-center gap-2 rounded-full bg-[#080d19]/55 px-5 text-sm font-bold ring-1 ring-white/15 backdrop-blur-md transition-colors hover:bg-[#F47721] hover:ring-[#F47721] sm:top-8 sm:left-8"
        >
          <span aria-hidden="true">←</span> Back to the cabin
        </button>
        <div className="absolute inset-x-5 bottom-10 sm:inset-x-12 sm:bottom-14">
          <p className="cw-rise text-[0.7rem] font-extrabold tracking-[0.3em] text-[#FF9A52] uppercase">
            Window {pad(index + 1)} · {city.name}, {city.country}
          </p>
          <h1
            className="cw-rise jr-display mt-3 text-[clamp(2.6rem,8vw,6.5rem)] leading-[0.95] font-semibold"
            style={{ '--cw-delay': '120ms' } as CSSProperties}
          >
            {item.title} <span className="jr-italic text-[#FFB27A]">&amp; {item.italic}</span>
          </h1>
          {view !== null && (
            <p
              className="cw-rise mt-4 max-w-xl text-sm text-[#C9D3E1]"
              style={{ '--cw-delay': '240ms' } as CSSProperties}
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
        <DiscoverShelf city={city} category={category} />
      </div>
    </div>
  )
}

/* -------------------------------------------------------------------- cabin */

type Stage =
  | { kind: 'opening' }
  | { kind: 'cabin' }
  | { kind: 'category'; category: WindowCategory; view: WindowView | null }

function Cabin({
  city,
  tripName,
  dates,
}: {
  city: TripDestination
  tripName: string
  dates: string | null
}) {
  const reduced = useReducedMotion()
  const [stage, setStage] = useState<Stage>({ kind: 'opening' })

  useEffect(() => {
    if (stage.kind !== 'opening') return
    const timer = window.setTimeout(() => setStage({ kind: 'cabin' }), reduced ? 400 : OPENING_MS)
    return () => window.clearTimeout(timer)
  }, [stage.kind, reduced])

  // Esc or Enter skips the opening.
  useEffect(() => {
    if (stage.kind !== 'opening') return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' || event.key === 'Enter') setStage({ kind: 'cabin' })
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [stage.kind])

  const openWindow = (category: WindowCategory, view: WindowView | null) => {
    withViewTransition(() => {
      setStage({ kind: 'category', category, view })
      window.scrollTo(0, 0)
    })
  }

  if (stage.kind === 'category') {
    return (
      <CategoryScene
        city={city}
        category={stage.category}
        view={stage.view}
        onBack={() => withViewTransition(() => setStage({ kind: 'cabin' }))}
      />
    )
  }

  const opening = stage.kind === 'opening'
  return (
    <main className="relative h-svh min-h-[560px] overflow-hidden bg-[#04070e] text-[#F4F7FC]">
      <div aria-hidden="true" className="cw-camera absolute inset-0" data-stage={stage.kind}>
        <img
          src={CABIN_PHOTO.src}
          alt=""
          fetchPriority="high"
          className="absolute inset-0 size-full object-cover object-[38%_50%]"
        />
        <div className="cw-tint absolute inset-0" />
        <div className="cw-lights absolute inset-0" />
      </div>
      <div aria-hidden="true" className="cw-grade pointer-events-none absolute inset-0" />

      <div
        data-stage={stage.kind}
        className="cw-title-block absolute inset-x-5 top-[30svh] text-center md:top-[32svh]"
      >
        <p
          className="cw-rise text-[0.7rem] font-extrabold tracking-[0.34em] text-[#FF9A52] uppercase"
          style={{ '--cw-delay': '900ms' } as CSSProperties}
        >
          Your journey begins here
        </p>
        <h1
          className="cw-rise jr-display mt-4 text-[clamp(2.8rem,8vw,6.8rem)] leading-[0.95] font-semibold [text-shadow:0_10px_40px_rgb(0_0_0/0.55)]"
          style={{ '--cw-delay': '1300ms' } as CSSProperties}
        >
          {tripName}
        </h1>
        <p
          className="cw-rise mt-4 text-base text-[#D5DDE9] sm:text-lg"
          style={{ '--cw-delay': '1750ms' } as CSSProperties}
        >
          <span className="jr-italic text-[#FFB27A]">{city.name}</span>, {city.country}
          {dates !== null && <span className="text-[#9AAAC0]"> · {dates}</span>}
        </p>
      </div>

      {opening && (
        <button
          type="button"
          onClick={() => setStage({ kind: 'cabin' })}
          className="absolute right-5 bottom-6 z-10 rounded-full bg-white/8 px-4 py-2 text-xs font-bold text-[#C9D3E1] ring-1 ring-white/15 backdrop-blur-md hover:text-[#F4F7FC]"
        >
          Skip intro
        </button>
      )}

      <WindowWall city={city} shown={!opening} onOpen={openWindow} />

      <p className="absolute bottom-2 left-4 z-10 text-[0.6rem] text-[#9AAAC0]/70">
        <Credit label="Cabin" photo={CABIN_PHOTO} /> · <Credit label="Sky" photo={CLOUDS_PHOTO} />
      </p>
    </main>
  )
}

/* --------------------------------------------------------------------- page */

/** The prototype page: a city from ?city=slug (any supported city), optional trip name and dates. */
export function CabinPrototype() {
  const [params] = useState(readParams)
  const city = useCity(params.city)
  const [draft, setDraft] = useState(params.city)

  const go = (event: FormEvent) => {
    event.preventDefault()
    const next = new URLSearchParams(window.location.search)
    next.set('city', draft.trim().toLowerCase())
    window.location.search = next.toString()
  }

  return (
    <div className="mj-root cw-root min-h-svh bg-[#080d19] font-sans">
      <form
        onSubmit={go}
        className="fixed top-3 right-3 z-50 flex items-center gap-2 rounded-full bg-[#080d19]/70 py-1 pr-1 pl-3 text-xs text-[#9AAAC0] ring-1 ring-white/10 backdrop-blur-md"
      >
        <span className="font-extrabold tracking-[0.2em] text-[#FF9A52] uppercase">Prototype</span>
        <label className="sr-only" htmlFor="cw-city">
          City slug
        </label>
        <input
          id="cw-city"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          className="w-28 rounded-full bg-white/8 px-3 py-1.5 text-[#F4F7FC] outline-none focus:ring-1 focus:ring-[#F47721]"
        />
        <button
          type="submit"
          className="rounded-full bg-[#F47721] px-3 py-1.5 font-bold text-white"
        >
          Fly
        </button>
      </form>

      {city.error !== null ? (
        <p className="grid min-h-svh place-items-center px-6 text-center text-[#C9D3E1]">
          “{params.city}” is not a city TRIPLY knows. Try another slug, such as paris or rome.
        </p>
      ) : city.data === null ? (
        <div className="min-h-svh bg-[#04070e]" />
      ) : (
        <Cabin
          key={city.data.id}
          city={city.data}
          tripName={params.name ?? city.data.name}
          dates={formatDates(params.start, params.end)}
        />
      )}
    </div>
  )
}
