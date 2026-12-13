/** Straight-line ("as the crow flies") distances between coordinates, and their labels. */

export interface LatLon {
  latitude: number
  longitude: number
}

const EARTH_RADIUS_M = 6_371_008.8

/** True for real coordinates only (no invented or default 0,0 values are ever shown). */
export function hasCoordinates(point: Partial<LatLon>): point is LatLon {
  const { latitude, longitude } = point
  return (
    typeof latitude === 'number' &&
    typeof longitude === 'number' &&
    Number.isFinite(latitude) &&
    Number.isFinite(longitude) &&
    Math.abs(latitude) <= 90 &&
    Math.abs(longitude) <= 180
  )
}

/** Great-circle distance in metres (haversine). */
export function straightLineMeters(a: LatLon, b: LatLon): number {
  const rad = Math.PI / 180
  const dLat = (b.latitude - a.latitude) * rad
  const dLon = (b.longitude - a.longitude) * rad
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * Math.sin(dLon / 2) ** 2
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)))
}

const kmFormat = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 })
const wholeKmFormat = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 })

/** "40 m", "950 m", "1.2 km", "37 km", "1,240 km". */
export function formatDistance(meters: number): string {
  if (meters < 1000) return `${Math.max(10, Math.round(meters / 10) * 10)} m`
  const km = meters / 1000
  return `${(km < 10 ? kmFormat : wholeKmFormat).format(km)} km`
}
