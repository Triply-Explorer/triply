import type { DegreeRectangle } from './countryGeometry.ts'

/**
 * Spin the World: where the spin has to stop. Pure functions (no Cesium), so they can be
 * tested without a browser.
 */

/** Longitude in [-180, 180). */
export function wrapLongitude(lon: number): number {
  return ((((lon + 180) % 360) + 360) % 360) - 180
}

/** Middle longitude of a country's area; handles areas that cross the antimeridian (west > east). */
export function rectangleCenterLongitude(rectangle: DegreeRectangle): number {
  const east = rectangle.east < rectangle.west ? rectangle.east + 360 : rectangle.east
  return wrapLongitude((rectangle.west + east) / 2)
}

/**
 * Degrees the camera travels eastward so that, after `turns` full turns, it stands above
 * `toLon`: always at least `turns` turns and less than one more, so every spin looks alike.
 */
export function spinDegreesTo(fromLon: number, toLon: number, turns: number): number {
  const rest = (((toLon - fromLon) % 360) + 360) % 360
  return Math.max(0, Math.floor(turns)) * 360 + rest
}

/** Ease-out (cubic): fast at first, then slowing down to a gentle stop, like a globe on a stand. */
export function easeOutCubic(t: number): number {
  const clamped = Math.min(1, Math.max(0, t))
  return 1 - Math.pow(1 - clamped, 3)
}
