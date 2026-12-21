import { useId } from 'react'
import { AIRPLANE_PATHS } from '../../../components/brand/airplane.ts'
import { formatDistance } from '../../destinations/distance.ts'
import { tripLegs } from '../tripInsights.ts'
import type { Trip } from '../types.ts'
import { delay, useInView, useMediaQuery, useReducedMotion } from './midnightMotion.ts'

interface Point {
  x: number
  y: number
}

/**
 * Places the stops in a box from their real coordinates (a simple equirectangular
 * projection, longitudes scaled by the cosine of the mean latitude), centred and fitted.
 */
function project(trip: Trip, width: number, height: number, padX: number, padY: number): Point[] {
  const stops = trip.destinations
  if (stops.length === 0) return []
  // Routes across the date line: keep longitudes continuous.
  const lons = stops.map((city) => city.longitude)
  const crossesDateLine = Math.max(...lons) - Math.min(...lons) > 180
  const meanLat = stops.reduce((sum, city) => sum + city.latitude, 0) / stops.length
  const k = Math.cos((meanLat * Math.PI) / 180)
  const raw = stops.map((city) => ({
    x: (crossesDateLine && city.longitude < 0 ? city.longitude + 360 : city.longitude) * k,
    y: -city.latitude,
  }))
  const xs = raw.map((p) => p.x)
  const ys = raw.map((p) => p.y)
  const minX = Math.min(...xs)
  const maxX = Math.max(...xs)
  const minY = Math.min(...ys)
  const maxY = Math.max(...ys)
  const spanX = maxX - minX
  const spanY = maxY - minY
  const scale =
    spanX < 1e-6 && spanY < 1e-6
      ? 0
      : Math.min(
          spanX < 1e-6 ? Infinity : (width - 2 * padX) / spanX,
          spanY < 1e-6 ? Infinity : (height - 2 * padY) / spanY,
        )
  const cx = (minX + maxX) / 2
  const cy = (minY + maxY) / 2
  return raw.map((p) => ({ x: width / 2 + (p.x - cx) * scale, y: height / 2 + (p.y - cy) * scale }))
}

/** Control point of a gentle arc from a to b, bowing upwards. */
function arcControl(a: Point, b: Point): Point {
  const mx = (a.x + b.x) / 2
  const my = (a.y + b.y) / 2
  const dx = b.x - a.x
  const dy = b.y - a.y
  const length = Math.hypot(dx, dy) || 1
  let nx = -dy / length
  let ny = dx / length
  if (ny > 0) {
    nx = -nx
    ny = -ny
  }
  const bow = Math.min(length * 0.24, 180)
  return { x: mx + nx * bow, y: my + ny * bow }
}

/**
 * The trip's route as a cinematic schematic map: stops placed from their real coordinates,
 * arcs that draw themselves in route order, and the TRIPLY plane flying the whole route.
 */
export function RouteMap({ trip }: { trip: Trip }) {
  const compact = useMediaQuery('(max-width: 639px)')
  const reduced = useReducedMotion()
  const [ref, inView] = useInView<HTMLDivElement>()
  const ids = useId()
  const width = compact ? 1000 : 1600
  const height = compact ? 760 : 820
  const points = project(trip, width, height, compact ? 170 : 220, compact ? 150 : 140)
  const legs = tripLegs(trip)
  const arcs = legs.map((leg, index) => {
    const a = points[index] ?? { x: 0, y: 0 }
    const b = points[index + 1] ?? a
    const c = arcControl(a, b)
    return {
      leg,
      a,
      b,
      c,
      mid: { x: 0.25 * a.x + 0.5 * c.x + 0.25 * b.x, y: 0.25 * a.y + 0.5 * c.y + 0.25 * b.y },
    }
  })
  const flightPath = arcs
    .map(
      (arc, index) =>
        `${index === 0 ? `M${arc.a.x} ${arc.a.y} ` : ''}Q${arc.c.x} ${arc.c.y} ${arc.b.x} ${arc.b.y}`,
    )
    .join(' ')
  const stroke = compact ? 5 : 4

  return (
    <div
      ref={ref}
      className="mj-glass relative overflow-hidden rounded-[1.75rem]"
      style={{ aspectRatio: `${width} / ${height}` }}
    >
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="absolute inset-0 size-full"
        role="img"
        aria-label={`Route map: ${trip.destinations.map((city) => city.name).join(' to ')}`}
      >
        <defs>
          <pattern id={`${ids}-dots`} width="40" height="40" patternUnits="userSpaceOnUse">
            <circle cx="2" cy="2" r="1.6" fill="rgb(255 255 255 / 0.07)" />
          </pattern>
          <radialGradient id={`${ids}-glow`}>
            <stop offset="0%" stopColor="#F47721" stopOpacity="0.55" />
            <stop offset="100%" stopColor="#F47721" stopOpacity="0" />
          </radialGradient>
          <linearGradient id={`${ids}-arc`} x1="0" x2="1">
            <stop offset="0%" stopColor="#FFB27A" />
            <stop offset="100%" stopColor="#F47721" />
          </linearGradient>
          <filter id={`${ids}-blur`} x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="6" />
          </filter>
        </defs>

        <rect width={width} height={height} fill={`url(#${ids}-dots)`} />
        {/* Faint parallels, like a navigator's chart. */}
        {Array.from({ length: 7 }, (_, index) => (
          <line
            key={index}
            x1="0"
            x2={width}
            y1={((index + 1) * height) / 8}
            y2={((index + 1) * height) / 8}
            stroke="rgb(255 255 255 / 0.035)"
            strokeWidth="1.5"
          />
        ))}

        {arcs.map((arc, index) => {
          const d = `M${arc.a.x} ${arc.a.y} Q${arc.c.x} ${arc.c.y} ${arc.b.x} ${arc.b.y}`
          return (
            <g key={`${arc.leg.from.id}-${arc.leg.to.id}`}>
              <path
                d={d}
                fill="none"
                stroke="rgb(255 255 255 / 0.12)"
                strokeWidth={stroke * 0.6}
                strokeDasharray="3 14"
                strokeLinecap="round"
              />
              {inView && (
                <>
                  <path
                    d={d}
                    pathLength={1}
                    fill="none"
                    stroke="#F47721"
                    strokeOpacity="0.45"
                    strokeWidth={stroke * 3}
                    filter={`url(#${ids}-blur)`}
                    className="mj-draw"
                    style={delay(300 + index * 450)}
                  />
                  <path
                    d={d}
                    pathLength={1}
                    fill="none"
                    stroke={`url(#${ids}-arc)`}
                    strokeWidth={stroke}
                    strokeLinecap="round"
                    className="mj-draw"
                    style={delay(300 + index * 450)}
                  />
                </>
              )}
            </g>
          )
        })}

        {points.map((point, index) => (
          <g key={trip.destinations[index]?.id ?? index}>
            <circle cx={point.x} cy={point.y} r="70" fill={`url(#${ids}-glow)`} opacity="0.45" />
            <circle
              cx={point.x}
              cy={point.y}
              r="26"
              fill="#F47721"
              className="mj-halo"
              style={delay(index * 400)}
            />
            <circle
              cx={point.x}
              cy={point.y}
              r="11"
              fill="#080D19"
              stroke="#F47721"
              strokeWidth="5"
            />
            <circle cx={point.x} cy={point.y} r="4.5" fill="#F4F7FC" />
          </g>
        ))}

        {!reduced && inView && arcs.length > 0 && (
          <g opacity="0.95">
            <animateMotion
              dur={`${Math.max(7, arcs.length * 3.5)}s`}
              begin="1.6s"
              repeatCount="indefinite"
              rotate="auto"
              path={flightPath}
              keyPoints="0;1"
              keyTimes="0;1"
              calcMode="spline"
              keySplines="0.45 0 0.55 1"
            />
            <g transform={`rotate(90) scale(${compact ? 0.9 : 0.75}) translate(-32 -32)`}>
              {AIRPLANE_PATHS.map((path, index) => (
                <path key={index} d={path.d} fill={path.fill} />
              ))}
            </g>
          </g>
        )}
      </svg>

      {/* Labels in HTML so they stay crisp and readable at every size. */}
      {points.map((point, index) => {
        const city = trip.destinations[index]
        if (city === undefined) return null
        const below = point.y < height * 0.3
        return (
          <div
            key={city.id}
            className="pointer-events-none absolute flex flex-col items-center text-center"
            style={{
              left: `${(point.x / width) * 100}%`,
              top: `${(point.y / height) * 100}%`,
              transform: `translate(-50%, ${below ? '1.1rem' : 'calc(-100% - 1.1rem)'})`,
            }}
          >
            <span className="flex items-center gap-1.5 rounded-full bg-[#080D19]/70 px-2.5 py-1 text-xs font-extrabold whitespace-nowrap text-[#F4F7FC] ring-1 ring-white/10 backdrop-blur sm:text-sm">
              <span className="text-[#FF9A52] tabular-nums">
                {String(index + 1).padStart(2, '0')}
              </span>
              <span className="max-w-[7rem] truncate sm:max-w-[11rem]">{city.name}</span>
            </span>
            <span className="mt-1 hidden text-[0.7rem] font-semibold text-[#9AAAC0] sm:block">
              {city.country}
            </span>
          </div>
        )
      })}
      {arcs.map((arc) => (
        <span
          key={`d-${arc.leg.from.id}-${arc.leg.to.id}`}
          className="pointer-events-none absolute hidden -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#F47721]/12 px-2 py-0.5 text-[0.68rem] font-bold whitespace-nowrap text-[#FFB27A] ring-1 ring-[#F47721]/25 md:block"
          style={{ left: `${(arc.mid.x / width) * 100}%`, top: `${(arc.mid.y / height) * 100}%` }}
        >
          {formatDistance(arc.leg.meters)}
        </span>
      ))}

      {trip.destinations.length === 1 && (
        <p className="absolute inset-x-0 bottom-4 text-center text-xs font-semibold text-[#9AAAC0]">
          Add another city to draw your route.
        </p>
      )}
    </div>
  )
}
