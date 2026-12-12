import { MathUtils, Vector3 } from 'three'

/** The globe is a unit sphere: 1 scene unit = Earth's radius (≈6 371 km). */
export const EARTH_RADIUS = 1

/**
 * Converts geographic coordinates (degrees) to a point in 3D space.
 *
 * Axes, chosen to match how Three.js wraps an equirectangular map around a sphere:
 * - +Y points to the North Pole.
 * - +X points to latitude 0°, longitude 0° (Gulf of Guinea, south of Ghana).
 * - −Z points to longitude 90° E, +Z to longitude 90° W.
 */
export function latLngToVector3(
  latitude: number,
  longitude: number,
  radius: number = EARTH_RADIUS,
): Vector3 {
  const lat = MathUtils.degToRad(latitude)
  const lng = MathUtils.degToRad(longitude)

  return new Vector3(
    radius * Math.cos(lat) * Math.cos(lng),
    radius * Math.sin(lat),
    -radius * Math.cos(lat) * Math.sin(lng),
  )
}
