import { useApiData } from '../../lib/api/useApiData.ts'
import { ApiError, apiGet } from '../../lib/api/client.ts'
import { isRecord } from '../../lib/api/guards.ts'
import type { Destination } from '../destinations/types.ts'
import { isDestination } from '../destinations/validation.ts'

/** A country as GET /countries returns it (api-contract §5.3). Only reliable catalog fields. */
export interface CountryInfo {
  code: string
  name: string
  continent: string | null
  destinationCount: number
  capital: string | null
  currency: { code: string; name: string | null } | null
  languages: string[]
  flagEmoji: string | null
}

const isNullableString = (value: unknown) => value === null || typeof value === 'string'

function isCountryInfo(value: unknown): value is CountryInfo {
  if (!isRecord(value)) return false
  const currency = value.currency
  return (
    typeof value.code === 'string' &&
    typeof value.name === 'string' &&
    isNullableString(value.continent) &&
    typeof value.destinationCount === 'number' &&
    isNullableString(value.capital) &&
    (currency === null ||
      (isRecord(currency) &&
        typeof currency.code === 'string' &&
        isNullableString(currency.name))) &&
    Array.isArray(value.languages) &&
    value.languages.every((item) => typeof item === 'string') &&
    isNullableString(value.flagEmoji)
  )
}

/** GET /countries (all ~250, publicly cached). */
async function fetchAllCountries(signal: AbortSignal): Promise<CountryInfo[]> {
  const { data } = await apiGet('/countries', { signal })
  if (!Array.isArray(data) || !data.every(isCountryInfo)) {
    throw new ApiError('invalid-response', 'The server sent countries in an unexpected format')
  }
  return data
}

/** The backend allows at most 100 per page. */
export const COUNTRY_CITY_LIMIT = 100

export interface CountryCities {
  items: Destination[]
  total: number
}

/** GET /destinations?country=XX&sort=-population: the country's cities, largest first. */
async function fetchCountryCities(code: string, signal: AbortSignal): Promise<CountryCities> {
  const { data, meta } = await apiGet('/destinations', {
    signal,
    params: { country: code, sort: '-population', page: 1, limit: COUNTRY_CITY_LIMIT },
  })
  if (!Array.isArray(data) || !data.every(isDestination)) {
    throw new ApiError('invalid-response', 'The server sent destinations in an unexpected format')
  }
  const total = isRecord(meta) && typeof meta.total === 'number' ? meta.total : data.length
  return { items: data, total }
}

export function useAllCountries() {
  return useApiData('countries:all', fetchAllCountries)
}

export function useCountryCities(code: string | null) {
  return useApiData(code === null ? null : `country-cities:${code}`, (signal) =>
    fetchCountryCities(code ?? '', signal),
  )
}

const languageNames = (() => {
  try {
    return new Intl.DisplayNames(['en'], { type: 'language' })
  } catch {
    return null
  }
})()

/** "tr-TR" → "Turkish"; unknown tags are shown as they are. Duplicates removed. */
export function languageLabels(tags: string[]): string[] {
  const labels = tags.map((tag) => {
    try {
      return languageNames?.of(tag.split('-')[0] ?? tag) ?? tag
    } catch {
      return tag
    }
  })
  return [...new Set(labels)]
}
