import { useEffect, useState } from 'react'
import countriesUrl from '../earth/data/countries-50m.json?url'
import { type CountryShape, parseCountryShapes } from '../earth/countryGeometry.ts'

/**
 * The flat world map of My World: Natural Earth's country shapes (the same file the globe
 * loads, so the browser serves it from its cache) drawn with the Equal Earth projection.
 * Pure geometry, no map library.
 */

const A1 = 1.340264
const A2 = -0.081106
const A3 = 0.000893
const A4 = 0.003796
const M = Math.sqrt(3) / 2

/** Map width in SVG units; the height follows from the projection. */
export const MAP_WIDTH = 1000
const SCALE = MAP_WIDTH / (2 * 2.70663)
/** Latitudes shown: Antarctica and the far Arctic are left out (nothing to visit there). */
const NORTH = 83.5
const SOUTH = -57

/** Equal Earth: longitude/latitude in degrees → x/y in SVG units (y down). */
export function project(lon: number, lat: number): [number, number] {
  const lambda = (lon * Math.PI) / 180
  const theta = Math.asin(M * Math.sin((lat * Math.PI) / 180))
  const t2 = theta * theta
  const t6 = t2 * t2 * t2
  const x =
    (2 * Math.sqrt(3) * lambda * Math.cos(theta)) /
    (3 * (A1 + 3 * A2 * t2 + t6 * (7 * A3 + 9 * A4 * t2)))
  const y = theta * (A1 + A2 * t2 + t6 * (A3 + A4 * t2))
  return [MAP_WIDTH / 2 + x * SCALE, -y * SCALE]
}

/**
 * The inverse of project: x/y in SVG units → [longitude, latitude] in degrees, or null off
 * the map. Equal Earth has no closed-form inverse for the latitude, so θ is found with a few
 * Newton steps (exact to far below a pixel).
 */
export function unproject(x: number, y: number): [number, number] | null {
  const px = (x - MAP_WIDTH / 2) / SCALE
  const py = -y / SCALE
  let theta = py
  for (let step = 0; step < 12; step += 1) {
    const t2 = theta * theta
    const t6 = t2 * t2 * t2
    const f = theta * (A1 + A2 * t2 + t6 * (A3 + A4 * t2)) - py
    const fPrime = A1 + 3 * A2 * t2 + t6 * (7 * A3 + 9 * A4 * t2)
    const delta = f / fPrime
    theta -= delta
    if (Math.abs(delta) < 1e-9) break
  }
  const t2 = theta * theta
  const t6 = t2 * t2 * t2
  const sinLat = Math.sin(theta) / M
  if (Math.abs(sinLat) > 1) return null
  const lambda =
    (px * 3 * (A1 + 3 * A2 * t2 + t6 * (7 * A3 + 9 * A4 * t2))) /
    (2 * Math.sqrt(3) * Math.cos(theta))
  const lon = (lambda * 180) / Math.PI
  const lat = (Math.asin(sinLat) * 180) / Math.PI
  if (lon < -180 || lon > 180 || lat < SOUTH || lat > NORTH) return null
  return [lon, lat]
}

const TOP = project(0, NORTH)[1]
const BOTTOM = project(0, SOUTH)[1]
/** The SVG viewBox of the map: x 0…MAP_WIDTH, y from the northern to the southern edge. */
export const MAP_VIEWBOX = { x: 0, y: TOP, width: MAP_WIDTH, height: BOTTOM - TOP }

export interface MapCountry {
  code: string | null
  name: string
  /** SVG path of every polygon (outlines and holes, even-odd fill). */
  d: string
  /** Where a label or a highlight centres. */
  label: [number, number]
  /** Approximate land area (square degrees × cos latitude): decides which names fit. */
  size: number
  /** [minX, minY, maxX, maxY] in map units of the largest polygon (neighbours for colouring). */
  box: [number, number, number, number]
}

/** Points closer than this (SVG units) to the last kept one are dropped: a lighter path. */
const MIN_STEP = 0.55

function ringPath(ring: number[]): string {
  let d = ''
  let lastX = Infinity
  let lastY = Infinity
  let kept = 0
  for (let i = 0; i < ring.length; i += 2) {
    const [x, y] = project(ring[i] ?? 0, ring[i + 1] ?? 0)
    const last = i >= ring.length - 2
    if (!last && Math.abs(x - lastX) < MIN_STEP && Math.abs(y - lastY) < MIN_STEP) continue
    d += `${kept === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`
    lastX = x
    lastY = y
    kept += 1
  }
  return kept >= 3 ? `${d}Z` : ''
}

function toMapCountry(shape: CountryShape): MapCountry {
  const d = shape.polygons.flatMap((polygon) => polygon.map(ringPath)).join('')
  let main = 0
  shape.areas.forEach((area, index) => {
    if (area > (shape.areas[main] ?? 0)) main = index
  })
  const [west, south, east, north] = shape.boxes[main] ?? [0, 0, 0, 0]
  const [x1, y1] = project(west, north)
  const [x2, y2] = project(east, south)
  const [x3] = project(west, south)
  const [x4] = project(east, north)
  return {
    code: shape.code,
    name: shape.name,
    d,
    label: project(shape.labelLon, shape.labelLat),
    size: shape.areas.reduce((sum, area) => sum + area, 0),
    box: [Math.min(x1, x3), y1, Math.max(x2, x4), y2],
  }
}

/** Meridians every 30° and parallels every 30°, as one faint path. */
export function graticulePath(): string {
  let d = ''
  for (let lon = -180; lon <= 180; lon += 30) {
    for (let lat = SOUTH; lat <= NORTH; lat += 1.5) {
      const [x, y] = project(lon, lat)
      d += `${lat === SOUTH ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`
    }
  }
  for (let lat = -30; lat <= 60; lat += 30) {
    for (let lon = -180; lon <= 180; lon += 3) {
      const [x, y] = project(lon, lat)
      d += `${lon === -180 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`
    }
  }
  return d
}

/** The outline of the projected world (the map's edge), clipped to the shown latitudes. */
export function outlinePath(): string {
  let d = ''
  for (let lat = SOUTH; lat <= NORTH; lat += 1) {
    const [x, y] = project(-180, lat)
    d += `${lat === SOUTH ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`
  }
  for (let lat = NORTH; lat >= SOUTH; lat -= 1) {
    const [x, y] = project(180, lat)
    d += `L${x.toFixed(1)} ${y.toFixed(1)}`
  }
  return `${d}Z`
}

let memory: Promise<MapCountry[]> | null = null

function loadMapCountries(): Promise<MapCountry[]> {
  memory ??= fetch(countriesUrl)
    .then((response) => {
      if (!response.ok) throw new Error(`Map data request failed (${response.status})`)
      return response.json() as Promise<unknown>
    })
    .then((json) =>
      parseCountryShapes(json)
        .shapes.filter((shape) => shape.code !== 'AQ')
        .map(toMapCountry),
    )
    .catch((error: unknown) => {
      memory = null
      throw error
    })
  return memory
}

/** The projected countries, loaded once per page. */
export function useMapCountries(): {
  countries: MapCountry[] | null
  failed: boolean
  retry: () => void
} {
  const [state, setState] = useState<{ countries: MapCountry[] | null; failed: boolean }>({
    countries: null,
    failed: false,
  })
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let live = true
    loadMapCountries().then(
      (countries) => {
        if (live) setState({ countries, failed: false })
      },
      () => {
        if (live) setState({ countries: null, failed: true })
      },
    )
    return () => {
      live = false
    }
  }, [attempt])
  return {
    ...state,
    retry: () => {
      setState({ countries: null, failed: false })
      setAttempt((n) => n + 1)
    },
  }
}
