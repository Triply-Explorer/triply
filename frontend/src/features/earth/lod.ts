/**
 * Level of detail: what the Earth shows at which distance.
 *
 * Everything is driven by one number, the map "zoom", computed from the camera height and
 * the size of the viewport (a bigger screen shows more detail at the same height):
 *
 *   zoom ≈ 0.5  whole globe (≈15 000 km up)       zoom ≈ 4   one country (≈1 500 km)
 *   zoom ≈ 2    a continent (≈5 000 km)          zoom ≈ 6   a region (≈350 km)
 *   zoom ≈ 9    a city (≈40 km)                  zoom ≈ 12  streets (≈5 km)
 *
 * Each step up the zoom halves the camera height. Thresholds use hysteresis: something
 * appears at `threshold` but only disappears below `threshold − HYSTERESIS`, so labels do
 * not flicker when the user stops right on a threshold.
 */

export const HYSTERESIS = 0.25

/** Height (metres) at which zoom = 0 on a 900 px tall viewport. */
const ZOOM_REFERENCE_HEIGHT = 22_000_000
const REFERENCE_VIEWPORT_PX = 900

export function zoomFromHeight(heightMeters: number, viewportPx: number): number {
  const scale = Math.max(viewportPx, 320) / REFERENCE_VIEWPORT_PX
  return Math.log2((ZOOM_REFERENCE_HEIGHT * scale) / Math.max(heightMeters, 1))
}

export type ExplorationLevel = 1 | 2 | 3 | 4 | 5 | 6

export interface LevelInfo {
  level: ExplorationLevel
  name: string
  /** The zoom at which this level starts. */
  fromZoom: number
}

export const LEVELS: readonly LevelInfo[] = [
  { level: 1, name: 'Global view', fromZoom: -Infinity },
  { level: 2, name: 'Continental view', fromZoom: 1.8 },
  { level: 3, name: 'Country view', fromZoom: 3.3 },
  { level: 4, name: 'Regional view', fromZoom: 5.3 },
  { level: 5, name: 'City view', fromZoom: 8.3 },
  // Extension point for nearby places / attractions (not implemented yet).
  { level: 6, name: 'Local exploration', fromZoom: 11.5 },
]

/** The level for `zoom`, staying on `current` while the zoom is within the hysteresis band. */
export function levelForZoom(zoom: number, current: ExplorationLevel): ExplorationLevel {
  let target: ExplorationLevel = 1
  for (const info of LEVELS) {
    if (zoom >= info.fromZoom) target = info.level
  }
  if (target === current) return current

  // Moving up: the new level must be passed by the margin; moving down likewise.
  const boundary = target > current ? LEVELS[target - 1] : LEVELS[current - 1]
  if (boundary === undefined) return target
  const margin = target > current ? zoom - boundary.fromZoom : boundary.fromZoom - zoom
  return margin >= HYSTERESIS / 2 ? target : current
}

/** Shown from `threshold`, hidden again only below `threshold − HYSTERESIS`. */
export function isWithinZoom(zoom: number, threshold: number, wasShown: boolean): boolean {
  return zoom >= (wasShown ? threshold - HYSTERESIS : threshold)
}

// ---- Countries ------------------------------------------------------------------------

/** Country picking (click/hover on land) works up to the country level; closer, clicks belong to cities. */
export const COUNTRY_PICK_MAX_ZOOM = 5.3
/** Country names give way to city names in regional and city views. */
export const COUNTRY_LABEL_MAX_ZOOM = 6.2

/**
 * Natural Earth's MIN_LABEL (≈1.7 for Russia or Brazil, 4–7 for small states) suggests the
 * web-map zoom at which a country name fits. Our zoom scale starts lower, hence the offset.
 */
export function countryLabelMinZoom(minLabel: number): number {
  return minLabel - 1.6
}

// ---- Cities -----------------------------------------------------------------------------

/** City data is requested once the camera is close enough to see single countries. */
export const CITY_DATA_MIN_ZOOM = 2.8
/** From here on, every destination of the countries in view is loaded (all pages). */
export const ALL_CITIES_MIN_ZOOM = 5.5

export interface CityImportance {
  /** Position in the country's list sorted by population (0 = largest); null if unknown. */
  rank: number | null
  isCapital: boolean
  isFeatured: boolean
}

/**
 * Population rank → zoom at which a city appears. Read as: the 3 largest cities of a
 * country appear at country view, the top 20 in regional view, everything at city view.
 */
const RANK_THRESHOLDS: readonly [maxRank: number, zoom: number][] = [
  [0, 3.6],
  [2, 4.2],
  [7, 4.8],
  [19, 5.6],
  [49, 6.4],
  [99, 7.2],
  [199, 8.0],
]
const LAST_RANK_ZOOM = 8.8
const CAPITAL_ZOOM = 3.1
const FEATURED_ZOOM = 2.4
/** Cities of the selected country appear this much earlier ("show its priority cities"). */
export const SELECTED_COUNTRY_BOOST = 1.6

export function cityMinZoom(city: CityImportance): number {
  let zoom = LAST_RANK_ZOOM
  if (city.rank !== null) {
    for (const [maxRank, threshold] of RANK_THRESHOLDS) {
      if (city.rank <= maxRank) {
        zoom = threshold
        break
      }
    }
  }
  if (city.isCapital) zoom = Math.min(zoom, CAPITAL_ZOOM)
  if (city.isFeatured) zoom = Math.min(zoom, FEATURED_ZOOM)
  return zoom
}

/**
 * Lower number = more important (wins label collisions). The order follows the brief:
 * capitals, featured destinations, then population rank. Country names sit between the
 * very top cities and the rest. Tourism popularity is not in the data, so it is not used.
 */
export function cityPriority(city: CityImportance): number {
  if (city.isCapital) return 10
  if (city.isFeatured) return 20
  return 24 + Math.min(city.rank ?? 400, 400) * 0.5
}

export function countryLabelPriority(minLabel: number): number {
  return 27 + minLabel * 2
}

/** Things that were visible in the previous frame keep their place a little more easily. */
export const VISIBLE_BONUS = 3
