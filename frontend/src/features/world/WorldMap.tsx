import { type PointerEvent as ReactPointerEvent, useEffect, useMemo, useRef, useState } from 'react'
import { LocateIcon, MinusIcon, PlusIcon } from '../../components/icons.tsx'
import { useReducedMotion } from '../trips/pages/midnightMotion.ts'
import {
  MAP_VIEWBOX,
  type MapCountry,
  graticulePath,
  outlinePath,
  project,
  useMapCountries,
} from './mapGeometry.ts'

export interface MapCity {
  /** The destination slug. */
  id: string
  name: string
  country: string
  countryCode: string
  latitude: number
  longitude: number
  /** The completed trips that went there (names). */
  trips: string[]
  /** The same trips, by id. */
  tripIds: string[]
}

/** A completed trip's way between its cities, in the order the trip has them. */
export interface MapRoute {
  /** The trip id. */
  id: string
  trip: string
  stops: { cityId: string; latitude: number; longitude: number }[]
}

/**
 * The path of a route: a gentle arc from each city to the next (bowing north, as flights
 * look on a map). Only the trip's own cities are on it.
 */
function routePath(stops: MapRoute['stops']): string | null {
  const points = stops.map((stop) => project(stop.longitude, stop.latitude))
  const first = points[0]
  if (first === undefined || points.length < 2) return null
  let d = `M${first[0].toFixed(1)} ${first[1].toFixed(1)}`
  for (let index = 1; index < points.length; index += 1) {
    const [ax, ay] = points[index - 1] ?? first
    const [bx, by] = points[index] ?? first
    const dx = bx - ax
    const dy = by - ay
    const length = Math.hypot(dx, dy)
    if (length < 0.5) continue
    let nx = -dy / length
    let ny = dx / length
    if (ny > 0) {
      nx = -nx
      ny = -ny
    }
    const bow = Math.min(length * 0.22, 60)
    const qx = (ax + bx) / 2 + nx * bow
    const qy = (ay + by) / 2 + ny * bow
    d += ` Q${qx.toFixed(1)} ${qy.toFixed(1)} ${bx.toFixed(1)} ${by.toFixed(1)}`
  }
  return d.includes('Q') ? d : null
}

interface Tip {
  x: number
  y: number
  title: string
  detail: string
  hint?: string
}

/** Where the map looks: zoom and the centre, in map units. */
interface View {
  k: number
  cx: number
  cy: number
}

const MAX_ZOOM = 6
const GRATICULE = graticulePath()
const OUTLINE = outlinePath()
const MAP_RIGHT = MAP_VIEWBOX.x + MAP_VIEWBOX.width
const MAP_BOTTOM = MAP_VIEWBOX.y + MAP_VIEWBOX.height
const MAP_ASPECT = MAP_VIEWBOX.width / MAP_VIEWBOX.height

/** The opening's delay of one stamped country (a CSS variable read by myWorld.css). */
function stagger(code: string | null, order: ReadonlyMap<string, number>, step: number) {
  const index = code === null ? 0 : (order.get(code) ?? 0)
  return { ['--i' as string]: `${(index * step).toFixed(0)}ms` }
}

const clamp = (value: number, min: number, max: number) =>
  max < min ? (min + max) / 2 : Math.min(Math.max(value, min), max)

/**
 * The part of the map that fills a frame of this shape at zoom 1: the whole world on a wide
 * frame, a slice of it (that can be dragged sideways) on a narrow one.
 */
function baseSize(aspect: number) {
  return aspect >= MAP_ASPECT
    ? { w: MAP_VIEWBOX.width, h: MAP_VIEWBOX.width / aspect }
    : { w: MAP_VIEWBOX.height * aspect, h: MAP_VIEWBOX.height }
}

/** The visible rectangle of a view, kept inside the map. */
function frameOf(view: View, aspect: number) {
  const base = baseSize(aspect)
  const w = base.w / view.k
  const h = base.h / view.k
  const x = clamp(view.cx - w / 2, MAP_VIEWBOX.x, MAP_RIGHT - w)
  const y = clamp(view.cy - h / 2, MAP_VIEWBOX.y, MAP_BOTTOM - h)
  return { x, y, w, h }
}

/**
 * The large map of My World: countries with a passport stamp glow amber, cities of completed
 * trips are amber lights joined by the routes of those trips. Hover or focus shows what is
 * there in a small glass panel; a click on a country or a city opens it (`onSelect`).
 * + / −, a double click and dragging move in. Only stamps and completed trips are drawn:
 * nothing on it is guessed.
 *
 * `awakening` plays the page's opening ("Atlas Awakening", myWorld.css) once the country
 * shapes are drawn: the map settles out of a distant perspective, the stamped countries
 * light one after another, then the cities, then the routes draw themselves.
 */
export function WorldMap({
  stamped,
  cities,
  routes = [],
  selected,
  selectedCity = null,
  onSelect,
  awakening = false,
  onReady,
  focusTrips = null,
  flash = null,
  envelopes = null,
  onEnvelope,
  className = '',
}: {
  /** Stamped country code → the line shown for it ("First visited 14 Jul 2019"). */
  stamped: ReadonlyMap<string, string>
  cities: MapCity[]
  /** Routes of completed trips (two cities or more). */
  routes?: MapRoute[]
  /** A country picked from the passport or on the map. */
  selected: string | null
  /** A city picked on the map (its destination slug). */
  selectedCity?: string | null
  onSelect: (code: string | null, name: string, cityId?: string) => void
  awakening?: boolean
  /** Called once the country shapes are drawn. */
  onReady?: () => void
  /**
   * Trips in focus (a year picked on the page): cities and routes of other trips fade back.
   * null: every trip is in focus.
   */
  focusTrips?: ReadonlySet<string> | null
  /** A country stamped a moment ago: it lights up once (a glow and a ring), then stays lit. */
  flash?: string | null
  /**
   * Postcard mode: countries with a postcard to past me (code → country name). Each gets an
   * envelope at its label point; a click opens that country's postcard (`onEnvelope`).
   */
  envelopes?: ReadonlyMap<string, string> | null
  onEnvelope?: (code: string, name: string) => void
  /** Sizes the frame (its height); the map fills it. */
  className?: string
}) {
  const { countries, failed, retry } = useMapCountries()
  const ready = countries !== null
  useEffect(() => {
    if (ready) onReady?.()
  }, [ready, onReady])
  const reduced = useReducedMotion()
  const boxRef = useRef<HTMLDivElement>(null)
  const [tip, setTip] = useState<Tip | null>(null)
  const [aspect, setAspect] = useState(MAP_ASPECT)
  const [chosenView, setView] = useState<View | null>(null)
  const drag = useRef<{
    id: number
    x: number
    y: number
    cx: number
    cy: number
    moved: boolean
  } | null>(null)

  // The frame's shape decides how much of the world fits in it.
  useEffect(() => {
    const box = boxRef.current
    if (box === null) return
    const observer = new ResizeObserver(([entry]) => {
      const rect = entry?.contentRect
      if (rect !== undefined && rect.width > 0 && rect.height > 0)
        setAspect(rect.width / rect.height)
    })
    observer.observe(box)
    return () => observer.disconnect()
  }, [])

  const points = useMemo(
    () => cities.map((city) => ({ city, at: project(city.longitude, city.latitude) })),
    [cities],
  )
  const byCode = useMemo(() => {
    const map = new Map<string, MapCountry>()
    for (const country of countries ?? []) if (country.code !== null) map.set(country.code, country)
    return map
  }, [countries])
  const routePaths = useMemo(
    () =>
      routes.flatMap((route) => {
        const d = routePath(route.stops)
        return d === null ? [] : [{ id: route.id, trip: route.trip, d }]
      }),
    [routes],
  )
  // The order the stamped countries light up in when the map opens.
  const stampOrder = useMemo(
    () => new Map([...stamped.keys()].map((code, i) => [code, i])),
    [stamped],
  )
  const citiesByCountry = useMemo(() => {
    const map = new Map<string, number>()
    for (const city of cities) map.set(city.countryCode, (map.get(city.countryCode) ?? 0) + 1)
    return map
  }, [cities])

  // At first the frame centres on what the user has been to (it matters on a narrow screen).
  const home = useMemo<View>(() => {
    const spots: [number, number][] = points.map((point) => point.at)
    for (const code of stamped.keys()) {
      const country = byCode.get(code)
      if (country !== undefined) spots.push(country.label)
    }
    if (spots.length === 0) return { k: 1, cx: 540, cy: MAP_VIEWBOX.y + MAP_VIEWBOX.height * 0.42 }
    const cx = spots.reduce((sum, [x]) => sum + x, 0) / spots.length
    const cy = spots.reduce((sum, [, y]) => sum + y, 0) / spots.length
    return { k: 1, cx, cy }
  }, [points, stamped, byCode])
  const view = chosenView ?? home
  const frame = frameOf(view, aspect)
  const movable = frame.w < MAP_VIEWBOX.width - 0.5 || frame.h < MAP_VIEWBOX.height - 0.5

  // A country picked elsewhere (the passport) glides into the frame.
  const viewRef = useRef(view)
  useEffect(() => {
    viewRef.current = view
  })
  const selectedLabel = selected === null ? null : (byCode.get(selected)?.label ?? null)
  const [sx, sy] = selectedLabel ?? [NaN, NaN]
  useEffect(() => {
    if (Number.isNaN(sx)) return
    const from = viewRef.current
    const to = { k: from.k, cx: sx, cy: sy }
    if (reduced) {
      const frameId = requestAnimationFrame(() => setView(to))
      return () => cancelAnimationFrame(frameId)
    }
    const start = performance.now()
    let frameId = 0
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / 700)
      const e = 1 - (1 - t) ** 3
      setView({
        k: from.k,
        cx: from.cx + (to.cx - from.cx) * e,
        cy: from.cy + (to.cy - from.cy) * e,
      })
      if (t < 1) frameId = requestAnimationFrame(step)
    }
    frameId = requestAnimationFrame(step)
    return () => cancelAnimationFrame(frameId)
  }, [sx, sy, reduced])

  /** The view of `frame` again, as a centre (so the map stays put when it is clamped). */
  const settled = (): View => ({ k: view.k, cx: frame.x + frame.w / 2, cy: frame.y + frame.h / 2 })

  /** Zooms keeping the point at (fx, fy) — fractions of the frame — in place. */
  function zoom(factor: number, fx = 0.5, fy = 0.5) {
    const current = settled()
    const k = Math.min(MAX_ZOOM, Math.max(1, current.k * factor))
    const px = frame.x + frame.w * fx
    const py = frame.y + frame.h * fy
    const base = baseSize(aspect)
    const w = base.w / k
    const h = base.h / k
    setView({ k, cx: px - w * fx + w / 2, cy: py - h * fy + h / 2 })
  }

  function showTip(event: { clientX: number; clientY: number }, next: Omit<Tip, 'x' | 'y'>) {
    const box = boxRef.current?.getBoundingClientRect()
    if (box === undefined) return
    setTip({ x: event.clientX - box.left, y: event.clientY - box.top, ...next })
  }

  function tipAt(element: Element, next: Omit<Tip, 'x' | 'y'>) {
    const rect = element.getBoundingClientRect()
    showTip({ clientX: rect.left + rect.width / 2, clientY: rect.top }, next)
  }

  function onPointerDown(event: ReactPointerEvent<SVGSVGElement>) {
    if (!movable || event.button !== 0) return
    const current = settled()
    drag.current = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      cx: current.cx,
      cy: current.cy,
      moved: false,
    }
  }

  function onPointerMove(event: ReactPointerEvent<SVGSVGElement>) {
    const current = drag.current
    if (current === null || current.id !== event.pointerId) return
    const box = boxRef.current?.getBoundingClientRect()
    if (box === undefined) return
    const dx = event.clientX - current.x
    const dy = event.clientY - current.y
    if (!current.moved && Math.hypot(dx, dy) < 4) return
    if (!current.moved) event.currentTarget.setPointerCapture(event.pointerId)
    current.moved = true
    setTip(null)
    const unitsPerPx = frame.w / box.width
    const next = frameOf(
      { k: view.k, cx: current.cx - dx * unitsPerPx, cy: current.cy - dy * unitsPerPx },
      aspect,
    )
    setView({ k: view.k, cx: next.x + next.w / 2, cy: next.y + next.h / 2 })
  }

  function onPointerUp() {
    // The click that ends a drag must not open a country: forget the drag after it.
    const current = drag.current
    if (current?.moved === true) setTimeout(() => (drag.current = null), 0)
    else drag.current = null
  }

  const flashAt = flash !== null && stamped.has(flash) ? (byCode.get(flash)?.label ?? null) : null
  const markerRadius = 4.2 / Math.sqrt(view.k)
  const lineScale = 1 / Math.sqrt(view.k)
  // Staggers of the opening, kept inside about a second and a half however much there is.
  const countryStep = Math.min(110, 520 / Math.max(1, stamped.size))
  const cityStep = Math.min(70, 280 / Math.max(1, cities.length))
  const routeStep = Math.min(100, 120 / Math.max(1, routePaths.length - 1))
  const stampedCountries = countries?.filter(
    (country) => country.code !== null && stamped.has(country.code),
  )

  return (
    <div
      ref={boxRef}
      className={`mw-map relative isolate overflow-hidden ${awakening ? 'mw-awaken' : ''} ${ready ? 'mw-ready' : ''} ${className}`}
      onPointerLeave={() => setTip(null)}
    >
      <div className="mw-stage absolute inset-0">
        <svg
          viewBox={`${frame.x} ${frame.y} ${frame.w} ${frame.h}`}
          preserveAspectRatio="xMidYMid slice"
          role="img"
          aria-label={`World map: ${stamped.size} stamped ${stamped.size === 1 ? 'country' : 'countries'}, ${cities.length} ${cities.length === 1 ? 'city' : 'cities'} from completed trips`}
          className={`absolute inset-0 block size-full touch-pan-y select-none ${movable ? 'cursor-grab active:cursor-grabbing' : ''}`}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onDoubleClick={(event) => {
            const box = event.currentTarget.getBoundingClientRect()
            zoom(2, (event.clientX - box.left) / box.width, (event.clientY - box.top) / box.height)
          }}
        >
          <defs>
            <radialGradient id="mw-land-glow" cx="50%" cy="40%" r="75%">
              <stop offset="0%" stopColor="#FFC08F" />
              <stop offset="100%" stopColor="#F47721" />
            </radialGradient>
            <filter id="mw-glow" x="-50%" y="-50%" width="200%" height="200%">
              <feGaussianBlur stdDeviation="3" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
            <filter id="mw-bloom" x="-20%" y="-20%" width="140%" height="140%">
              <feGaussianBlur stdDeviation="7" />
            </filter>
          </defs>
          <path d={OUTLINE} className="mw-ocean" />
          <path d={GRATICULE} className="mw-graticule" />
          {/* One blurred copy of the stamped countries: their soft amber light on the sea. */}
          {stampedCountries !== undefined && stampedCountries.length > 0 && (
            <g className="mw-bloom" filter="url(#mw-bloom)" aria-hidden="true">
              {stampedCountries.map((country, index) => (
                <path
                  key={`${country.code}-${index}`}
                  d={country.d}
                  fillRule="evenodd"
                  style={stagger(country.code, stampOrder, countryStep)}
                />
              ))}
            </g>
          )}
          {countries?.map((country: MapCountry, index) => {
            const line = country.code === null ? undefined : stamped.get(country.code)
            const isStamped = line !== undefined
            const visits = country.code === null ? 0 : (citiesByCountry.get(country.code) ?? 0)
            return (
              <path
                key={`${country.code ?? 'x'}-${index}`}
                d={country.d}
                fillRule="evenodd"
                data-code={country.code ?? undefined}
                style={isStamped ? stagger(country.code, stampOrder, countryStep) : undefined}
                className={`mw-country ${country.code !== null ? 'mw-pickable' : ''} ${isStamped ? 'mw-stamped' : ''} ${
                  country.code !== null && country.code === selected ? 'mw-selected' : ''
                } ${isStamped && country.code === flash ? 'mw-flash' : ''}`}
                onPointerMove={(event) => {
                  if (drag.current?.moved === true) return
                  showTip(event, {
                    title: country.name,
                    detail: isStamped ? line : 'Not in your passport yet',
                    hint:
                      visits > 0
                        ? `${visits} ${visits === 1 ? 'city' : 'cities'} on completed trips`
                        : country.code !== null
                          ? isStamped
                            ? 'Click to open its stamp'
                            : 'Click to stamp it'
                          : undefined,
                  })
                }}
                onPointerLeave={() => setTip(null)}
                onClick={() => {
                  if (drag.current?.moved === true || country.code === null) return
                  onSelect(country.code === selected ? null : country.code, country.name)
                }}
              />
            )
          })}
          {selected !== null && byCode.get(selected) !== undefined && (
            <path d={byCode.get(selected)?.d} fillRule="evenodd" className="mw-selected-outline" />
          )}
          {flashAt !== null && (
            <g
              key={`flash-${flash ?? ''}`}
              aria-hidden="true"
              className="mw-flash-ring"
              transform={`translate(${flashAt[0].toFixed(1)} ${flashAt[1].toFixed(1)})`}
            >
              <circle r={16 / Math.sqrt(view.k)} />
              <circle r={16 / Math.sqrt(view.k)} className="mw-flash-ring-late" />
            </g>
          )}
          {/* Your travel footprint: each completed trip's way between its own cities. */}
          {routePaths.length > 0 && (
            <g className="mw-routes" aria-hidden="true">
              {routePaths.map((route, index) => (
                <g
                  key={route.id}
                  className={`mw-focusable ${
                    focusTrips !== null && !focusTrips.has(route.id) ? 'mw-dim' : ''
                  }`}
                  style={{ ['--i' as string]: `${(index * routeStep).toFixed(0)}ms` }}
                >
                  {awakening && (
                    <mask
                      id={`mw-route-reveal-${index}`}
                      maskUnits="userSpaceOnUse"
                      x={MAP_VIEWBOX.x - 50}
                      y={MAP_VIEWBOX.y - 50}
                      width={MAP_VIEWBOX.width + 100}
                      height={MAP_VIEWBOX.height + 100}
                    >
                      <path d={route.d} pathLength={1} className="mw-route-reveal" />
                    </mask>
                  )}
                  <path d={route.d} className="mw-route-glow" strokeWidth={3.2 * lineScale} />
                  <path
                    d={route.d}
                    className="mw-route"
                    data-route={route.id}
                    strokeWidth={1.25 * lineScale}
                    strokeDasharray={`${(3.4 * lineScale).toFixed(2)} ${(3 * lineScale).toFixed(2)}`}
                    mask={awakening ? `url(#mw-route-reveal-${index})` : undefined}
                  />
                </g>
              ))}
            </g>
          )}
          {points.map(({ city, at: [x, y] }, index) => (
            <g
              key={city.id}
              tabIndex={0}
              role="button"
              aria-label={`${city.name}, ${city.country}: ${city.trips.join(', ')}`}
              data-city={city.id}
              className={`mw-city mw-focusable ${city.id === selectedCity ? 'mw-city-on' : ''} ${
                focusTrips !== null && !city.tripIds.some((id) => focusTrips.has(id))
                  ? 'mw-dim'
                  : ''
              }`}
              transform={`translate(${x.toFixed(1)} ${y.toFixed(1)})`}
              onPointerMove={(event) =>
                showTip(event, {
                  title: city.name,
                  detail: city.country,
                  hint: city.trips.join(' · '),
                })
              }
              onPointerLeave={() => setTip(null)}
              onFocus={(event) =>
                tipAt(event.currentTarget, {
                  title: city.name,
                  detail: city.country,
                  hint: city.trips.join(' · '),
                })
              }
              onBlur={() => setTip(null)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault()
                  onSelect(city.countryCode, city.country, city.id)
                }
              }}
              onClick={() => {
                if (drag.current?.moved !== true) onSelect(city.countryCode, city.country, city.id)
              }}
            >
              <g
                className="mw-city-in"
                style={{ ['--i' as string]: `${(index * cityStep).toFixed(0)}ms` }}
              >
                <circle r={markerRadius * 3.2} className="mw-city-halo" />
                <circle r={markerRadius * 1.9} className="mw-city-hit" />
                <circle r={markerRadius} className="mw-city-dot" filter="url(#mw-glow)" />
              </g>
            </g>
          ))}
        </svg>
      </div>
      <div aria-hidden="true" className="mw-vignette pointer-events-none absolute inset-0" />

      {/* Postcard mode: one envelope per postcard, at the country's label point. A button of
          its own (44px, whatever the zoom), so a small country such as the Bahamas is easy
          to hit. Under the zoom buttons, which stay usable. */}
      {envelopes !== null && envelopes.size > 0 && countries !== null && (
        <ul
          aria-label="Postcards on the map"
          className="pointer-events-none absolute inset-0 z-[5]"
        >
          {[...envelopes].map(([code, name]) => {
            const at = byCode.get(code)?.label
            if (at === undefined) return null
            const left = ((at[0] - frame.x) / frame.w) * 100
            const top = ((at[1] - frame.y) / frame.h) * 100
            if (left < 0 || left > 100 || top < 0 || top > 100) return null
            return (
              <li
                key={code}
                className="absolute"
                style={{ left: `${left.toFixed(2)}%`, top: `${top.toFixed(2)}%` }}
              >
                <button
                  type="button"
                  data-envelope={code}
                  onClick={() => onEnvelope?.(code, name)}
                  onPointerEnter={() => setTip(null)}
                  className="mw-envelope pointer-events-auto absolute flex size-11 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full"
                >
                  <span aria-hidden="true" className="mw-envelope-in">
                    <svg viewBox="0 0 28 20" className="h-[1.15rem] w-[1.6rem]">
                      <rect
                        x="1"
                        y="1"
                        width="26"
                        height="18"
                        rx="2.5"
                        className="mw-envelope-paper"
                      />
                      <path d="M2 2.5 14 11.5 26 2.5" className="mw-envelope-flap" />
                      <circle cx="14" cy="11.2" r="3.1" className="mw-envelope-seal" />
                    </svg>
                  </span>
                  <span className="sr-only">Open the postcard from {name}</span>
                </button>
              </li>
            )
          })}
        </ul>
      )}

      {countries === null && !failed && (
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-white/[0.03] motion-safe:animate-pulse"
        />
      )}
      {failed && (
        <div
          role="alert"
          className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-center"
        >
          <p className="text-sm text-[#C9D3E1]">The map could not be drawn.</p>
          <button
            type="button"
            onClick={retry}
            className="mj-btn-glass h-10 rounded-full px-4 text-sm font-bold text-[#F4F7FC]"
          >
            Try again
          </button>
        </div>
      )}

      {/* Hover help only: what it says is also each city's name, and the country panel. */}
      {tip !== null && (
        <div
          aria-hidden="true"
          className="mw-tip pointer-events-none absolute z-20 max-w-64 -translate-x-1/2 -translate-y-[calc(100%+0.85rem)] rounded-2xl px-3.5 py-2.5 text-left"
          style={{ left: tip.x, top: tip.y }}
        >
          <p className="mt-display text-[1.05rem] leading-tight text-white">{tip.title}</p>
          <p className="text-xs font-semibold text-[#FFD2AD]">{tip.detail}</p>
          {tip.hint !== undefined && (
            <p className="mt-1 text-[0.7rem] leading-4 text-white/60">{tip.hint}</p>
          )}
        </div>
      )}

      <div className="absolute right-3 bottom-3 z-10 flex flex-col gap-1.5 sm:right-5 sm:bottom-5">
        <button
          type="button"
          onClick={() => zoom(1.6)}
          disabled={view.k >= MAX_ZOOM}
          className="mt-chip mt-chip-button flex size-9 items-center justify-center rounded-full text-white disabled:opacity-40 sm:size-10"
        >
          <PlusIcon className="size-4" strokeWidth="2.6" />
          <span className="sr-only">Zoom in</span>
        </button>
        <button
          type="button"
          onClick={() => (view.k / 1.6 <= 1.01 ? setView({ ...settled(), k: 1 }) : zoom(1 / 1.6))}
          disabled={view.k <= 1}
          className="mt-chip mt-chip-button flex size-9 items-center justify-center rounded-full text-white disabled:opacity-40 sm:size-10"
        >
          <MinusIcon className="size-4" strokeWidth="2.6" />
          <span className="sr-only">Zoom out</span>
        </button>
        <button
          type="button"
          onClick={() => setView(null)}
          disabled={chosenView === null}
          title="Reset view"
          className="mt-chip mt-chip-button flex size-9 items-center justify-center rounded-full text-white disabled:opacity-40 sm:size-10"
        >
          <LocateIcon className="size-4" strokeWidth="2.2" />
          <span className="sr-only">Reset view</span>
        </button>
      </div>
    </div>
  )
}
