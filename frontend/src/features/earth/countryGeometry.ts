import { isRecord } from '../../lib/api/guards.ts'

/**
 * Country shapes from Natural Earth (see data/README.md) and the geometry helpers the Earth
 * needs: "which country is at this longitude/latitude?" and "which area should the camera
 * show for this country?". Pure functions, no Cesium: easy to reason about and to test.
 */

/** A ring as a flat [lon, lat, lon, lat, …] array in degrees. */
export type FlatRing = number[]

export interface CountryShape {
  /** ISO 3166-1 alpha-2, as used by the backend; null for the few areas without one. */
  code: string | null
  name: string
  minLabel: number
  labelLon: number
  labelLat: number
  /** polygons → rings (first = outline, others = holes). */
  polygons: FlatRing[][]
  /** [west, south, east, north] of each polygon's outline. */
  boxes: [number, number, number, number][]
  /** Approximate area of each polygon (square degrees × cos latitude). */
  areas: number[]
}

export interface DegreeRectangle {
  /** West may be greater than east when the rectangle crosses the antimeridian. */
  west: number
  south: number
  east: number
  north: number
}

function isNumberArray(value: unknown): value is number[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'number')
}

function ringBox(ring: FlatRing): [number, number, number, number] {
  let west = Infinity
  let south = Infinity
  let east = -Infinity
  let north = -Infinity
  for (let i = 0; i < ring.length; i += 2) {
    const lon = ring[i] ?? 0
    const lat = ring[i + 1] ?? 0
    west = Math.min(west, lon)
    east = Math.max(east, lon)
    south = Math.min(south, lat)
    north = Math.max(north, lat)
  }
  return [west, south, east, north]
}

/** Shoelace area in square degrees, scaled by cos(latitude) so polar shapes are not inflated. */
function ringArea(ring: FlatRing): number {
  let sum = 0
  let latSum = 0
  const count = ring.length / 2
  for (let i = 0; i < ring.length; i += 2) {
    const j = (i + 2) % ring.length
    sum += (ring[i] ?? 0) * (ring[j + 1] ?? 0) - (ring[j] ?? 0) * (ring[i + 1] ?? 0)
    latSum += ring[i + 1] ?? 0
  }
  const meanLat = (latSum / count) * (Math.PI / 180)
  return (Math.abs(sum) / 2) * Math.cos(meanLat)
}

function toShape(value: unknown): CountryShape | null {
  if (!isRecord(value)) return null
  const { code, name, minLabel, label, polygons } = value
  if (
    (code !== null && (typeof code !== 'string' || !/^[A-Z]{2}$/.test(code))) ||
    typeof name !== 'string' ||
    typeof minLabel !== 'number' ||
    !isNumberArray(label) ||
    label.length !== 2 ||
    !Array.isArray(polygons)
  ) {
    return null
  }

  const validPolygons: FlatRing[][] = []
  for (const polygon of polygons) {
    if (!Array.isArray(polygon)) return null
    const rings = polygon.filter(isNumberArray).filter((ring) => ring.length >= 8)
    if (rings.length > 0) validPolygons.push(rings)
  }
  if (validPolygons.length === 0) return null

  return {
    code,
    name,
    minLabel,
    labelLon: label[0] ?? 0,
    labelLat: label[1] ?? 0,
    polygons: validPolygons,
    boxes: validPolygons.map((rings) => ringBox(rings[0] ?? [])),
    areas: validPolygons.map((rings) => ringArea(rings[0] ?? [])),
  }
}

/** Even-odd ray casting: is (lon, lat) inside this ring? */
function isInsideRing(ring: FlatRing, lon: number, lat: number): boolean {
  let inside = false
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    const xi = ring[i] ?? 0
    const yi = ring[i + 1] ?? 0
    const xj = ring[j] ?? 0
    const yj = ring[j + 1] ?? 0
    if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) {
      inside = !inside
    }
  }
  return inside
}

function isInsidePolygon(rings: FlatRing[], lon: number, lat: number): boolean {
  const [outline, ...holes] = rings
  if (outline === undefined || !isInsideRing(outline, lon, lat)) return false
  return !holes.some((hole) => isInsideRing(hole, lon, lat))
}

const CELL_DEGREES = 10

function cellKey(lonCell: number, latCell: number): number {
  return lonCell * 1000 + latCell
}

function cellOf(lon: number, lat: number): [number, number] {
  return [
    Math.min(Math.floor((lon + 180) / CELL_DEGREES), 35),
    Math.min(Math.floor((lat + 90) / CELL_DEGREES), 17),
  ]
}

/** Longitude difference in degrees, the short way round (−180…180). */
function lonDelta(a: number, b: number): number {
  return ((((a - b) % 360) + 540) % 360) - 180
}

export class CountryIndex {
  readonly shapes: CountryShape[]
  private readonly byCode = new Map<string, CountryShape>()
  /** 10° grid cell → indexes of the polygons whose box touches it ([shape, polygon]). */
  private readonly grid = new Map<number, [number, number][]>()

  constructor(shapes: CountryShape[]) {
    this.shapes = shapes
    shapes.forEach((shape, shapeIndex) => {
      if (shape.code !== null) this.byCode.set(shape.code, shape)
      shape.boxes.forEach(([west, south, east, north], polygonIndex) => {
        const [x0, y0] = cellOf(west, south)
        const [x1, y1] = cellOf(east, north)
        for (let x = x0; x <= x1; x++) {
          for (let y = y0; y <= y1; y++) {
            const key = cellKey(x, y)
            const list = this.grid.get(key) ?? []
            list.push([shapeIndex, polygonIndex])
            this.grid.set(key, list)
          }
        }
      })
    })
  }

  get(code: string): CountryShape | null {
    return this.byCode.get(code) ?? null
  }

  /** The country containing the point, or null over the sea. */
  find(lon: number, lat: number): CountryShape | null {
    const [x, y] = cellOf(lon, lat)
    for (const [shapeIndex, polygonIndex] of this.grid.get(cellKey(x, y)) ?? []) {
      const shape = this.shapes[shapeIndex]
      const box = shape?.boxes[polygonIndex]
      const rings = shape?.polygons[polygonIndex]
      if (shape === undefined || box === undefined || rings === undefined) continue
      if (lon < box[0] || lon > box[2] || lat < box[1] || lat > box[3]) continue
      if (isInsidePolygon(rings, lon, lat)) return shape
    }
    return null
  }

  /**
   * The area the camera should show for a country: its largest polygon plus nearby large
   * ones (Japan's main islands, not France's overseas departments), padded a little.
   * Handles countries that cross the antimeridian (Russia, Fiji): west > east then.
   */
  focusRectangle(shape: CountryShape): DegreeRectangle {
    let main = 0
    shape.areas.forEach((area, index) => {
      if (area > (shape.areas[main] ?? 0)) main = index
    })
    const mainBox = shape.boxes[main] ?? [
      shape.labelLon,
      shape.labelLat,
      shape.labelLon,
      shape.labelLat,
    ]
    const mainLon = (mainBox[0] + mainBox[2]) / 2
    const mainLat = (mainBox[1] + mainBox[3]) / 2
    const mainArea = shape.areas[main] ?? 0

    const boxes = shape.boxes.filter((box, index) => {
      if (index === main) return true
      const lon = (box[0] + box[2]) / 2
      const lat = (box[1] + box[3]) / 2
      const near = Math.abs(lonDelta(lon, mainLon)) < 25 && Math.abs(lat - mainLat) < 25
      return near && (shape.areas[index] ?? 0) >= mainArea * 0.02
    })

    // Express every longitude relative to the main polygon, so boxes on the other side of
    // the antimeridian line up with it.
    let west = Infinity
    let east = -Infinity
    let south = Infinity
    let north = -Infinity
    for (const [boxWest, boxSouth, boxEast, boxNorth] of boxes) {
      const shift = lonDelta(boxWest, mainLon) + mainLon - boxWest
      west = Math.min(west, boxWest + shift)
      east = Math.max(east, boxEast + shift)
      south = Math.min(south, boxSouth)
      north = Math.max(north, boxNorth)
    }

    const padLon = Math.max((east - west) * 0.12, 0.3)
    const padLat = Math.max((north - south) * 0.12, 0.3)
    const wrap = (lon: number) => ((((lon + 180) % 360) + 360) % 360) - 180
    return {
      west: wrap(west - padLon),
      east: wrap(east + padLon),
      south: Math.max(south - padLat, -89),
      north: Math.min(north + padLat, 89),
    }
  }
}

export function parseCountryShapes(json: unknown): CountryIndex {
  if (!isRecord(json) || !Array.isArray(json.countries)) {
    throw new Error('Country boundaries have an unexpected format')
  }
  const shapes = json.countries.map(toShape).filter((shape) => shape !== null)
  return new CountryIndex(shapes)
}

export function parseBorderLines(json: unknown): FlatRing[] {
  if (!isRecord(json) || !Array.isArray(json.lines)) {
    throw new Error('Country borders have an unexpected format')
  }
  return json.lines.filter(isNumberArray).filter((line) => line.length >= 4)
}

/**
 * Splits long segments so no step is longer than `maxStepDegrees`. Straight lines between
 * far-apart points would otherwise cut under the curved Earth (e.g. the 49th parallel).
 */
export function densify(ring: FlatRing, maxStepDegrees = 0.5): FlatRing {
  const result: FlatRing = []
  for (let i = 0; i < ring.length; i += 2) {
    const lon = ring[i] ?? 0
    const lat = ring[i + 1] ?? 0
    if (i > 0) {
      const prevLon = ring[i - 2] ?? 0
      const prevLat = ring[i - 1] ?? 0
      const steps = Math.ceil(
        Math.max(Math.abs(lon - prevLon), Math.abs(lat - prevLat)) / maxStepDegrees,
      )
      for (let step = 1; step < steps; step++) {
        const t = step / steps
        result.push(prevLon + (lon - prevLon) * t, prevLat + (lat - prevLat) * t)
      }
    }
    result.push(lon, lat)
  }
  return result
}
