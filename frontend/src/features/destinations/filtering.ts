import type { CountryOption, Destination } from './types.ts'

/** Value of the "All countries" option in the country filter. */
export const ALL_COUNTRIES = ''

/**
 * Makes text comparable for search:
 * "  İZMİR " → "izmir", "São Paulo" → "sao paulo", "Türkiye" → "turkiye".
 */
export function normalizeText(text: string): string {
  return (
    text
      .trim()
      .replace(/\s+/g, ' ')
      // Split letters from their accents (é → e + ´) and remove the accents.
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      // Turkish dotless ı has no accent to remove, so map it by hand.
      .replace(/ı/g, 'i')
  )
}

/** Returns the destinations that match the search text (city or country) and the country filter. */
export function filterDestinations(
  destinations: Destination[],
  query: string,
  countryCode: string,
): Destination[] {
  const searchText = normalizeText(query)

  return destinations.filter((destination) => {
    const matchesCountry = countryCode === ALL_COUNTRIES || destination.countryCode === countryCode
    const matchesSearch =
      searchText === '' ||
      normalizeText(destination.name).includes(searchText) ||
      normalizeText(destination.country).includes(searchText)

    return matchesCountry && matchesSearch
  })
}

/** Unique countries in the data, sorted by name, for the country filter. */
export function getCountryOptions(destinations: Destination[]): CountryOption[] {
  const countriesByCode = new Map<string, string>()
  for (const destination of destinations) {
    countriesByCode.set(destination.countryCode, destination.country)
  }

  return Array.from(countriesByCode, ([code, name]) => ({ code, name, capital: null })).sort(
    (a, b) => a.name.localeCompare(b.name, 'en'),
  )
}
