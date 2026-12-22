import type { MapCountry } from '../world/mapGeometry.ts'

/** Country fills: bright enough to tell neighbours apart on the dark ocean. */
const PALETTE = [
  '#4C7BD9',
  '#2FA69A',
  '#6DB36B',
  '#D9B44A',
  '#E08A4F',
  '#C95F6B',
  '#9B72CF',
  '#4FB3D9',
]

const displayNames = (() => {
  try {
    return new Intl.DisplayNames(['en'], { type: 'region' })
  } catch {
    return null
  }
})()

/** The short English name ("China", not "People's Republic of China"). */
export function countryName(country: Pick<MapCountry, 'code' | 'name'>): string {
  if (country.code !== null) {
    try {
      const name = displayNames?.of(country.code)
      if (name !== undefined && name !== country.code) return name
    } catch {
      // An unknown code: the map's own name below.
    }
  }
  return country.name
}

function overlaps(a: MapCountry['box'], b: MapCountry['box']): boolean {
  return a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3]
}

/**
 * A colour per country so that neighbours (approximated by overlapping boxes) differ: the
 * largest countries choose first, each takes the first colour no overlapping country has.
 */
export function colourCountries(countries: MapCountry[]): string[] {
  const order = countries.map((_, i) => i).sort((a, b) => countries[b].size - countries[a].size)
  const colours: number[] = Array.from({ length: countries.length }, () => -1)
  for (const i of order) {
    const taken = new Set<number>()
    order.forEach((j) => {
      if (colours[j] >= 0 && overlaps(countries[i].box, countries[j].box)) taken.add(colours[j])
    })
    let pick = PALETTE.findIndex((_, c) => !taken.has(c))
    if (pick < 0) pick = i % PALETTE.length
    colours[i] = pick
  }
  return colours.map((c) => PALETTE[c] ?? PALETTE[0])
}
