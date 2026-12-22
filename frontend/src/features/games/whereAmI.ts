/**
 * "Where am I?": the rules of Pit Stop's game, apart from the screen. Five rounds; each
 * shows a clue about a TRIPLY destination (a local dish, how the city is described, a photo,
 * the continent), the player drops a pin on the world map and scores by how close it lands.
 */

export const ROUNDS = 5
/** The most a round can give; each extra hint the player opens lowers it. */
export const ROUND_MAX = 5000
export const HINT_COSTS = [0, 1000, 2000] as const
const EARTH_RADIUS_KM = 6371

/**
 * Great-circle distance in kilometres (the haversine formula, the same one the route
 * suggestion uses on the server).
 */
export function distanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const rad = Math.PI / 180
  const dLat = (lat2 - lat1) * rad
  const dLon = (lon2 - lon1) * rad
  const a =
    Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(a)))
}

/**
 * Points for a guess: the round's maximum on the spot, half at about 1 000 km, almost
 * nothing past 5 000 km. Within 25 km counts as a bullseye.
 */
export function roundPoints(km: number, max: number): number {
  if (km <= 25) return max
  return Math.round(max * Math.exp(-km / 1450))
}

/** Other names a country goes by in the clue texts (hidden as well). */
const COUNTRY_ALIASES: Record<string, string[]> = {
  TR: ['Turkey', 'Türkiye', 'Turkish', 'Ottoman'],
  IT: ['Italian'],
  FR: ['French'],
  ES: ['Spanish'],
  GR: ['Greek'],
  DE: ['German'],
  GB: ['British', 'English'],
  US: ['American'],
  JP: ['Japanese'],
  CN: ['Chinese'],
  EG: ['Egyptian'],
  HU: ['Hungarian'],
  PT: ['Portuguese'],
  NL: ['Dutch'],
  CZ: ['Czech'],
  MX: ['Mexican'],
  IN: ['Indian'],
  TH: ['Thai'],
  MA: ['Moroccan'],
  ZA: ['South African'],
  BR: ['Brazilian'],
  AR: ['Argentine', 'Argentinian'],
  KR: ['Korean'],
  AE: ['Emirati'],
  AT: ['Austrian'],
  HR: ['Croatian'],
  PE: ['Peruvian'],
  VN: ['Vietnamese'],
}

const escape = (word: string) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** The clue's text with the city's and the country's names (and adjectives) hidden. */
export function hideNames(
  text: string,
  city: string,
  country: string,
  countryCode: string,
): string {
  const words = [city, country, ...(COUNTRY_ALIASES[countryCode] ?? [])]
    .filter((word) => word.trim().length > 1)
    .sort((a, b) => b.length - a.length)
  if (words.length === 0) return text
  const pattern = new RegExp(`\\b(${words.map(escape).join('|')})(['’]s)?\\b`, 'giu')
  return text.replace(pattern, '▢▢▢')
}

/** Picks n different items, in random order (Fisher–Yates on a copy). */
export function pickRandom<T>(items: readonly T[], n: number, random = Math.random): T[] {
  const copy = [...items]
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1))
    ;[copy[i], copy[j]] = [copy[j], copy[i]]
  }
  return copy.slice(0, n)
}

/** "1 234 km" in the app's English locale. */
export function formatKm(km: number): string {
  return `${Math.round(km).toLocaleString('en-US')} km`
}
