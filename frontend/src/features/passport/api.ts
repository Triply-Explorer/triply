import { ApiError, apiGet, apiSend } from '../../lib/api/client.ts'
import { isRecord } from '../../lib/api/guards.ts'
import type { Passport, PassportStamp } from './types.ts'

function invalid(): ApiError {
  return new ApiError('invalid-response', 'The server sent the passport in an unexpected format')
}

const stringOrNull = (value: unknown) => (typeof value === 'string' ? value : null)

function toStamp(value: unknown): PassportStamp {
  if (
    !isRecord(value) ||
    typeof value.countryCode !== 'string' ||
    typeof value.country !== 'string' ||
    typeof value.stampedAt !== 'string'
  ) {
    throw invalid()
  }
  return {
    countryCode: value.countryCode,
    country: value.country,
    flagEmoji: stringOrNull(value.flagEmoji),
    continent: stringOrNull(value.continent),
    firstVisitedOn: stringOrNull(value.firstVisitedOn),
    stampedAt: value.stampedAt,
    source: value.source === 'TRIP' ? 'TRIP' : 'MANUAL',
    tripId: stringOrNull(value.tripId),
  }
}

function toPassport(value: unknown): Passport {
  if (!isRecord(value) || !Array.isArray(value.stamps) || !isRecord(value.stats)) throw invalid()
  const { stats } = value
  const number = (field: unknown) => (typeof field === 'number' && field >= 0 ? field : 0)
  return {
    stamps: value.stamps.map(toStamp),
    stats: {
      countries: number(stats.countries),
      totalCountries: number(stats.totalCountries),
      percentOfWorld: number(stats.percentOfWorld),
      continents: number(stats.continents),
      continentsVisited: Array.isArray(stats.continentsVisited)
        ? stats.continentsVisited.filter((item): item is string => typeof item === 'string')
        : [],
    },
  }
}

/** GET /users/me/passport */
export async function fetchPassport(token: string, signal?: AbortSignal): Promise<Passport> {
  const { data } = await apiGet('/users/me/passport', { token, signal })
  return toPassport(data)
}

/** PUT /users/me/passport/:code (idempotent). Returns the updated passport. */
export async function stampCountry(
  token: string,
  countryCode: string,
  firstVisitedOn?: string | null,
): Promise<Passport> {
  const { data } = await apiSend('PUT', `/users/me/passport/${encodeURIComponent(countryCode)}`, {
    token,
    body: firstVisitedOn === undefined ? {} : { firstVisitedOn },
  })
  return toPassport(data)
}

/** DELETE /users/me/passport/:code (idempotent, 204). */
export async function removeStamp(token: string, countryCode: string): Promise<void> {
  await apiSend('DELETE', `/users/me/passport/${encodeURIComponent(countryCode)}`, { token })
}
