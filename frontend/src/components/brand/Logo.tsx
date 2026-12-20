import { type RefObject, useId, useLayoutEffect, useRef, useSyncExternalStore } from 'react'
import { AIRPLANE_OUTLINE, AIRPLANE_PATHS, AIRPLANE_VIEWBOX } from './airplane.ts'

/** The TRIPLY brand: the white airliner (see airplane.ts) and the wordmark. */

export const BRAND_NAME = 'TRIPLY'

/** The brand plane (nose up), outlined so it also reads on light backgrounds. */
export function AirplaneMark({ className = 'size-8' }: { className?: string }) {
  return (
    <svg viewBox={AIRPLANE_VIEWBOX} aria-hidden="true" className={className}>
      <AirplaneShape />
    </svg>
  )
}

/** The plane's paths in its own 64 × 64 box, nose up (see airplane.ts). */
function AirplaneShape() {
  const body = AIRPLANE_PATHS[0]
  return (
    <>
      {body !== undefined && (
        <path
          d={body.d}
          fill="none"
          stroke={AIRPLANE_OUTLINE.stroke}
          strokeOpacity={AIRPLANE_OUTLINE.strokeOpacity}
          strokeWidth={AIRPLANE_OUTLINE.strokeWidth}
          strokeLinejoin="round"
        />
      )}
      {AIRPLANE_PATHS.map((path) => (
        <path key={path.d} d={path.d} fill={path.fill} />
      ))}
    </>
  )
}

interface LogoProps {
  /** White wordmark for the dark Explore mode. */
  inverted?: boolean
  onClick: () => void
}

/** The bundled Blue Marble texture (Solar System Scope, CC BY 4.0), lowest level: 2 tiles. */
const EARTH_TILES = [0, 1].map((x) => `${import.meta.env.BASE_URL}earth/day/0/${x}/0.webp`)

const reducedMotionQuery = '(prefers-reduced-motion: reduce)'
function subscribeReducedMotion(onChange: () => void) {
  const media = window.matchMedia(reducedMotionQuery)
  media.addEventListener('change', onChange)
  return () => media.removeEventListener('change', onChange)
}
function usePrefersReducedMotion(): boolean {
  return useSyncExternalStore(
    subscribeReducedMotion,
    () => window.matchMedia(reducedMotionQuery).matches,
    () => true,
  )
}

/** A small, slowly turning Earth: the texture strip scrolls inside a shaded circle (no WebGL). */
export function LogoEarth({ className = 'size-8 sm:size-9' }: { className?: string }) {
  return (
    <span
      className={`relative block shrink-0 overflow-hidden rounded-full bg-[#1b4f8a] shadow-[0_2px_6px_-1px_rgb(7_29_64/0.45)] ${className}`}
    >
      <span className="logo-earth-strip absolute inset-y-0 left-0 flex h-full">
        {[...EARTH_TILES, ...EARTH_TILES].map((url, index) => (
          <img
            key={index}
            src={url}
            alt=""
            draggable={false}
            width={512}
            height={512}
            decoding="async"
            className="block h-full w-auto max-w-none"
          />
        ))}
      </span>
      {/* Night side, sunlight and atmosphere: makes the flat strip read as a sphere. */}
      <span className="absolute inset-0 rounded-full bg-[radial-gradient(circle_at_32%_30%,rgb(255_255_255/0.45)_0%,rgb(255_255_255/0)_38%),radial-gradient(circle_at_50%_50%,rgb(0_0_0/0)_55%,rgb(4_18_40/0.55)_100%)]" />
      <span className="absolute inset-0 rounded-full ring-1 ring-sky-200/60 ring-inset" />
    </span>
  )
}

/** Stroke width of the written letters (viewBox units; the cap height is 24). */
const STROKE = 5.5
/** The letters as pen strokes, in writing order: T → R → I → P → L → Y. */
const LETTER_STROKES = [
  'M0 2.75H15', // T bar
  'M7.5 2.75V24', // T stem
  'M21.75 24V2.75H28C32.5 2.75 34.5 5 34.5 8.4S32.5 14 28 14H21.75', // R stem and bowl
  'M27.5 14 35 24', // R leg
  'M42.75 0V24', // I
  'M52.5 24V2.75H59C63.5 2.75 65.5 5.25 65.5 8.9S63.5 15 59 15H52.5', // P
  'M73.75 0V21.25H85', // L
  'M88.5 0 96 11.5 103.5 0', // Y arms
  'M96 11.5V24', // Y stem
]
const VIEWBOX = { x: -1, y: -1, width: 106, height: 26 }

/** Pen speed while writing (units/s), between strokes, and while cruising. */
const WRITE_SPEED = 95
const MOVE_SPEED = 150
const CRUISE_SPEED = 72
const START_DELAY = 0.5
const TAKEOFF_SECONDS = 0.8
/** The plane's size in viewBox units (its own drawing is ~15 units long). */
const PLANE_SCALE = 0.85
/** The trail ends at the plane's tail, never ahead of it. */
const PLANE_TAIL = 5
/** How far outside the Earth the plane orbits (viewBox units). */
const ORBIT_GAP = 4.5
/** The cruise passes this low under the letters on its way back to the Earth. */
const UNDER_Y = 37

const smooth = (t: number) => t * t * (3 - 2 * t)
const clamp01 = (t: number) => Math.min(1, Math.max(0, t))
const degrees = (radians: number) => (radians * 180) / Math.PI

/** The wordmark is written once per page load; a remounted navbar shows it written. */
let wordmarkWritten = false

interface Point {
  x: number
  y: number
}
interface Pose {
  at: Point
  angle: number
}
/** One leg of the plane's journey, `u` running 0 → 1. */
interface Segment {
  duration: number
  pose: (u: number) => Pose
  opacity?: (u: number) => number
  onProgress?: (u: number) => void
}

/** A point and direction on a lifted (pen-up) curve between two points. */
function onArc(from: Point, to: Point, lift: number, t: number): Pose {
  const control = { x: (from.x + to.x) / 2, y: Math.min(from.y, to.y) - lift }
  const u = 1 - t
  const at = {
    x: u * u * from.x + 2 * u * t * control.x + t * t * to.x,
    y: u * u * from.y + 2 * u * t * control.y + t * t * to.y,
  }
  const dx = 2 * u * (control.x - from.x) + 2 * t * (to.x - control.x)
  const dy = 2 * u * (control.y - from.y) + 2 * t * (to.y - control.y)
  return { at, angle: degrees(Math.atan2(dy, dx)) }
}

/** Position and heading at a distance along an SVG path. */
function onPath(path: SVGPathElement, length: number, distance: number): Pose {
  const at = path.getPointAtLength(distance)
  const back = path.getPointAtLength(Math.max(0, distance - 0.6))
  const ahead = path.getPointAtLength(Math.min(length, distance + 0.6))
  return {
    at: { x: at.x, y: at.y },
    angle: degrees(Math.atan2(ahead.y - back.y, ahead.x - back.x)),
  }
}

/** Back to the Earth: down past the Y, low under the word, arriving at the orbit heading up. */
function returnPath(from: Point, c1: Point, c2: Point, orbit: Point): string {
  const under = { x: c2.x - 20, y: UNDER_Y }
  return (
    `M${from.x} ${from.y}C${c1.x} ${c1.y} ${c2.x} ${UNDER_Y} ${under.x} ${under.y}` +
    `C${orbit.x + 40} ${UNDER_Y} ${orbit.x} ${orbit.y + 16} ${orbit.x} ${orbit.y}`
  )
}

/** The brand plane, pointing along +x (so it can follow the path), ~13 units long. */
function Plane() {
  return (
    <g transform="scale(0.24) translate(-34 -32) rotate(90 32 32)">
      <AirplaneShape />
    </g>
  )
}

/**
 * The wordmark and its plane. On the first load the plane takes off from the Earth and
 * writes TRIPLY stroke by stroke; the letters then stay. After that it keeps cruising: once
 * around the Earth, over the word from T to Y drawing a dashed trail, and back to the Earth.
 * One animation frame loop moves the plane and draws the ink, so the two never drift apart.
 */
function WrittenWordmark({
  reduced,
  earthRef,
}: {
  reduced: boolean
  earthRef: RefObject<HTMLSpanElement | null>
}) {
  const id = useId().replace(/:/g, '')
  const svgRef = useRef<SVGSVGElement>(null)
  const planeRef = useRef<SVGGElement>(null)
  const strokeRefs = useRef<(SVGPathElement | null)[]>([])
  const trailRef = useRef<SVGGElement>(null)
  const flightRef = useRef<SVGPathElement>(null)
  const revealRef = useRef<SVGPathElement>(null)
  const returnRef = useRef<SVGPathElement>(null)

  useLayoutEffect(() => {
    const svg = svgRef.current
    const plane = planeRef.current
    const trail = trailRef.current
    const flight = flightRef.current
    const reveal = revealRef.current
    const back = returnRef.current
    const strokes = strokeRefs.current.filter((item) => item !== null)
    if (
      svg === null ||
      plane === null ||
      trail === null ||
      flight === null ||
      reveal === null ||
      back === null ||
      strokes.length !== LETTER_STROKES.length
    ) {
      return
    }
    const lengths = strokes.map((path) => path.getTotalLength())
    const setDrawn = (index: number, drawn: number) => {
      const path = strokes[index]
      const length = lengths[index] ?? 0
      if (path === undefined) return
      path.style.strokeDasharray = `${length} ${length}`
      path.style.strokeDashoffset = String(length - Math.min(length, drawn))
    }

    let angle = 0
    const placePlane = (pose: Pose, opacity: number) => {
      // Turn smoothly at corners: ease toward the new heading along the shortest way round.
      const delta = ((((pose.angle - angle) % 360) + 540) % 360) - 180
      angle = opacity === 0 ? pose.angle : angle + delta * 0.3
      plane.setAttribute(
        'transform',
        `translate(${pose.at.x} ${pose.at.y}) rotate(${angle}) scale(${PLANE_SCALE})`,
      )
      plane.style.opacity = String(opacity)
    }

    if (reduced) {
      strokes.forEach((_, index) => setDrawn(index, Infinity))
      plane.style.opacity = '0'
      trail.style.opacity = '0'
      return
    }

    /** The Earth's centre and radius in viewBox units, measured each lap (layouts change). */
    const earth = () => {
      const box = svg.getBoundingClientRect()
      const rect = earthRef.current?.getBoundingClientRect()
      const scale = VIEWBOX.height / Math.max(1, box.height)
      if (rect === undefined || rect.width === 0) return { center: { x: -30, y: 12 }, radius: 19 }
      return {
        center: {
          x: VIEWBOX.x + (rect.left + rect.width / 2 - box.left) * scale,
          y: VIEWBOX.y + (rect.top + rect.height / 2 - box.top) * scale,
        },
        radius: (rect.width / 2) * scale,
      }
    }
    const orbitStart = () => {
      const { center, radius } = earth()
      return { x: center.x + radius + ORBIT_GAP, y: center.y }
    }

    const pathSegment = (
      path: SVGPathElement,
      d: string,
      extra: Partial<Segment> = {},
    ): Segment => {
      path.setAttribute('d', d)
      const length = path.getTotalLength()
      return {
        duration: length / CRUISE_SPEED,
        pose: (u) => onPath(path, length, u * length),
        ...extra,
      }
    }

    /** Writing TRIPLY, then back to the Earth (first load only). */
    const writing = (): Segment[] => {
      const segments: Segment[] = []
      const start = orbitStart()
      segments.push({
        duration: START_DELAY,
        pose: () => ({ at: start, angle: -90 }),
        opacity: () => 0,
      })
      let position = start
      strokes.forEach((path, index) => {
        const length = lengths[index] ?? 0
        const first = path.getPointAtLength(0)
        const from = position
        const to = { x: first.x, y: first.y }
        const distance = Math.hypot(to.x - from.x, to.y - from.y)
        segments.push({
          duration: index === 0 ? TAKEOFF_SECONDS : Math.max(0.12, distance / MOVE_SPEED),
          pose: (u) => onArc(from, to, index === 0 ? 10 : Math.min(6, distance * 0.35), smooth(u)),
          opacity: index === 0 ? (u) => clamp01(u * 3) : undefined,
        })
        segments.push({
          duration: length / WRITE_SPEED,
          pose: (u) => onPath(path, length, u * length),
          onProgress: (u) => setDrawn(index, u * length),
        })
        const end = path.getPointAtLength(length)
        position = { x: end.x, y: end.y }
      })
      const orbit = orbitStart()
      segments.push(
        pathSegment(
          back,
          returnPath(
            position,
            { x: position.x, y: position.y + 10 },
            { x: position.x + 6, y: 0 },
            orbit,
          ),
          {
            onProgress: (u) => {
              if (u >= 1) wordmarkWritten = true
            },
          },
        ),
      )
      return segments
    }

    /** One lap: around the Earth, over the word with a dashed trail, back to the Earth. */
    const lap = (): Segment[] => {
      const { center, radius } = earth()
      const r = radius + ORBIT_GAP
      const o = { x: center.x + r, y: center.y }
      const end = { x: 101, y: -6 }
      const flightD = `M${o.x} ${o.y}C${o.x} ${o.y - 13} ${o.x + 16} -9 24 -8S90 -11 ${end.x} ${end.y}`
      reveal.setAttribute('d', flightD)
      const trailLength = (() => {
        flight.setAttribute('d', flightD)
        return flight.getTotalLength()
      })()
      reveal.style.strokeDasharray = `${trailLength} ${trailLength}`
      reveal.style.strokeDashoffset = String(trailLength)
      return [
        {
          // Counter-clockwise on screen: up the right side, over the top, round and back.
          duration: (2 * Math.PI * r) / CRUISE_SPEED,
          pose: (u) => {
            const theta = -2 * Math.PI * u
            return {
              at: { x: center.x + r * Math.cos(theta), y: center.y + r * Math.sin(theta) },
              angle: degrees(Math.atan2(-Math.cos(theta), Math.sin(theta))),
            }
          },
        },
        {
          duration: trailLength / CRUISE_SPEED,
          pose: (u) => onPath(flight, trailLength, u * trailLength),
          onProgress: (u) => {
            trail.style.opacity = '1'
            reveal.style.strokeDashoffset = String(
              trailLength - Math.max(0, u * trailLength - PLANE_TAIL),
            )
          },
        },
        pathSegment(
          back,
          returnPath(end, { x: end.x + 14, y: end.y + 4 }, { x: end.x + 14, y: 0 }, o),
          {
            // The finished trail stays a moment, then fades as the plane heads home.
            onProgress: (u) => {
              trail.style.opacity = String(1 - clamp01((u - 0.15) / 0.45))
            },
          },
        ),
      ]
    }

    trail.style.opacity = '0'
    let queue: Segment[]
    if (wordmarkWritten) {
      strokes.forEach((_, index) => setDrawn(index, Infinity))
      queue = lap()
    } else {
      strokes.forEach((_, index) => setDrawn(index, 0))
      queue = writing()
    }

    let segmentStart = performance.now() / 1000
    let frame = 0
    const tick = (nowMs: number) => {
      const now = nowMs / 1000
      let segment = queue[0]
      while (segment !== undefined && now - segmentStart >= segment.duration) {
        segment.onProgress?.(1)
        segmentStart += segment.duration
        queue.shift()
        if (queue.length === 0) queue = lap()
        segment = queue[0]
      }
      if (segment !== undefined) {
        const u = clamp01((now - segmentStart) / segment.duration)
        segment.onProgress?.(u)
        placePlane(segment.pose(u), segment.opacity?.(u) ?? 1)
      }
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [reduced, earthRef])

  return (
    <svg
      ref={svgRef}
      viewBox={`${VIEWBOX.x} ${VIEWBOX.y} ${VIEWBOX.width} ${VIEWBOX.height}`}
      role="img"
      aria-label={BRAND_NAME}
      className="h-[1.3rem] w-auto overflow-visible sm:h-[1.5rem]"
    >
      <defs>
        <mask
          id={`${id}-trail`}
          maskUnits="userSpaceOnUse"
          x="-80"
          y="-40"
          width="220"
          height="100"
        >
          <path ref={revealRef} fill="none" stroke="#fff" strokeWidth="6" />
        </mask>
      </defs>
      <g
        fill="none"
        stroke="currentColor"
        strokeWidth={STROKE}
        strokeLinejoin="miter"
        strokeMiterlimit={4}
      >
        {LETTER_STROKES.map((d, index) => (
          <path
            key={d}
            ref={(element) => {
              strokeRefs.current[index] = element
            }}
            d={d}
          />
        ))}
      </g>
      <g ref={trailRef} style={{ opacity: 0 }}>
        <path
          ref={flightRef}
          mask={`url(#${id}-trail)`}
          fill="none"
          stroke="#ff740f"
          strokeWidth="1.4"
          strokeLinecap="round"
          strokeDasharray="3 3.5"
        />
      </g>
      <path ref={returnRef} fill="none" stroke="none" />
      <g ref={planeRef} style={{ opacity: 0 }}>
        <Plane />
      </g>
    </svg>
  )
}

/** The logo is also the way back to the HOME screen. */
export function Logo({ inverted = false, onClick }: LogoProps) {
  const reduced = usePrefersReducedMotion()
  const earthRef = useRef<HTMLSpanElement>(null)

  return (
    <a
      href="?"
      onClick={(event) => {
        event.preventDefault()
        onClick()
      }}
      className="flex shrink-0 items-center rounded-xl py-1 pr-2"
    >
      <span className="flex items-center gap-2 sm:gap-2.5">
        <span ref={earthRef} className="block">
          <LogoEarth />
        </span>
        <span className={inverted ? 'text-white' : 'text-navy'}>
          <WrittenWordmark reduced={reduced} earthRef={earthRef} />
        </span>
      </span>
      <span className="sr-only">, home</span>
    </a>
  )
}
