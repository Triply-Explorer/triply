import type { CountryOption } from '../destinations/types.ts'

/**
 * Lower-cases and strips diacritics so "turkiye", "Türk" and "TÜRKIYE" all find Türkiye.
 * The Turkish dotless ı and dotted İ are folded to a plain i first (NFD alone keeps ı).
 */
export function foldCountryText(text: string): string {
  return text.replace(/[ıİ]/g, 'i').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim()
}

/** Common English names that differ from the catalog's country name, by country code. */
const ALIASES: Readonly<Record<string, readonly string[]>> = {
  TR: ['Turkey'],
  CZ: ['Czech Republic'],
  CI: ["Côte d'Ivoire"],
  US: ['USA', 'United States of America'],
  GB: ['UK', 'Great Britain', 'England'],
  NL: ['Holland'],
}

/**
 * Countries matching `query`: names that start with it first, then names with a word that
 * starts with it, then any other match; each group keeps the given (alphabetical) order.
 * An empty query returns every country.
 */
export function filterCountries(
  countries: readonly CountryOption[],
  query: string,
): CountryOption[] {
  const needle = foldCountryText(query)
  if (needle === '') return [...countries]
  const ranked: CountryOption[][] = [[], [], []]
  for (const country of countries) {
    const names = [country.name, ...(ALIASES[country.code] ?? [])].map(foldCountryText)
    let rank = 3
    for (const name of names) {
      if (name.startsWith(needle)) rank = Math.min(rank, 0)
      else if (name.split(/[\s'’().,-]+/).some((word) => word.startsWith(needle)))
        rank = Math.min(rank, 1)
      else if (name.includes(needle)) rank = Math.min(rank, 2)
    }
    if (rank < 3) ranked[rank].push(country)
  }
  return ranked.flat()
}
