/**
 * Links that open a place in Google Maps, using Google's documented "Maps URLs"
 * (https://developers.google.com/maps/documentation/urls/get-started). These are ordinary
 * links: no API key, no Google Cloud project and no billing are involved, and no Google map
 * data is shown inside TRIPLY.
 */

export interface MapPoint {
  latitude: number
  longitude: number
}

/** "41.008238,28.978359": six decimals ≈ 10 cm, the precision Google itself uses. */
function coordinates({ latitude, longitude }: MapPoint): string | null {
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null
  if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null
  return `${latitude.toFixed(6)},${longitude.toFixed(6)}`
}

/** Directions to the coordinates; Google uses the device's location as the starting point. */
export function googleMapsDirectionsUrl(point: MapPoint): string | null {
  const destination = coordinates(point)
  if (destination === null) return null
  return `https://www.google.com/maps/dir/?${new URLSearchParams({ api: '1', destination }).toString()}`
}
