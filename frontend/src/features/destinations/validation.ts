import { isRecord } from '../../lib/api/guards.ts'
import type { CountryOption, Destination, DestinationDetail } from './types.ts'

// Runtime checks for destination JSON from the API (see lib/api/guards.ts).

const COUNTRY_CODE_PATTERN = /^[A-Z]{2}$/

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== ''
}

function isNumberBetween(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max
}

export function isDestination(value: unknown): value is Destination {
  return (
    isRecord(value) &&
    isNonEmptyString(value.id) &&
    isNonEmptyString(value.name) &&
    isNonEmptyString(value.country) &&
    typeof value.countryCode === 'string' &&
    COUNTRY_CODE_PATTERN.test(value.countryCode) &&
    typeof value.continent === 'string' &&
    isNumberBetween(value.latitude, -90, 90) &&
    isNumberBetween(value.longitude, -180, 180) &&
    typeof value.description === 'string'
  )
}

/** Optional fields: a missing, empty or wrongly typed value becomes null (never a made-up value). */
function stringOrNull(value: unknown): string | null {
  return isNonEmptyString(value) ? value : null
}

/** Returns the detail fields the UI uses, or null when the required destination fields are invalid. */
export function toDestinationDetail(value: unknown): DestinationDetail | null {
  if (!isRecord(value) || !isDestination(value)) return null
  const record: Record<string, unknown> = value

  return {
    id: value.id,
    name: value.name,
    country: value.country,
    countryCode: value.countryCode,
    continent: value.continent,
    latitude: value.latitude,
    longitude: value.longitude,
    description: value.description,
    localName: stringOrNull(record.localName),
    adminRegion: stringOrNull(record.adminRegion),
    timezone: stringOrNull(record.timezone),
    population: isNumberBetween(record.population, 1, Number.MAX_SAFE_INTEGER)
      ? record.population
      : null,
    isCapital: typeof record.isCapital === 'boolean' ? record.isCapital : null,
  }
}

/** GET /countries items carry more fields (currency, languages…); the filter needs code and name. */
export function toCountryOption(value: unknown): CountryOption | null {
  if (
    !isRecord(value) ||
    typeof value.code !== 'string' ||
    !COUNTRY_CODE_PATTERN.test(value.code) ||
    !isNonEmptyString(value.name)
  ) {
    return null
  }
  return { code: value.code, name: value.name, capital: stringOrNull(value.capital) }
}
