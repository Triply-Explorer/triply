import { ApiError, apiGet } from '../../lib/api/client.ts'
import { isRecord } from '../../lib/api/guards.ts'
import { useApiData } from '../../lib/api/useApiData.ts'

/**
 * "Right now in …" data of a destination and its country guide: local time, weather, exchange
 * rate (api-contract §6.3, §6.5, §6.6) and GET /countries/:code (§5.5).
 */

export interface LocalTime {
  /** Minutes east of UTC, e.g. 180 for Istanbul. */
  utcOffsetMinutes: number
  utcOffset: string
  timezone: string
}

export interface CountryGuideCity {
  id: string
  name: string
  population: number | null
  isCapital: boolean
}

export interface CountryGuideFood {
  id: string
  name: string
  description: string
  city: { id: string; name: string } | null
}

export interface CountryGuide {
  code: string
  name: string
  flagEmoji: string | null
  continent: string | null
  capital: string | null
  currency: { code: string; name: string | null } | null
  languages: string[]
  destinationCount: number
  topDestinations: CountryGuideCity[]
  localFoods: CountryGuideFood[]
}

const invalid = (what: string) =>
  new ApiError('invalid-response', `The server sent ${what} in an unexpected format`)
const num = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)
const str = (value: unknown): value is string => typeof value === 'string'
export async function fetchLocalTime(slug: string, signal: AbortSignal): Promise<LocalTime> {
  const { data } = await apiGet(`/destinations/${encodeURIComponent(slug)}/time`, { signal })
  if (
    !isRecord(data) ||
    !num(data.utcOffsetMinutes) ||
    Math.abs(data.utcOffsetMinutes) > 840 ||
    !str(data.timezone)
  )
    throw invalid('the local time')
  return {
    utcOffsetMinutes: data.utcOffsetMinutes,
    utcOffset: str(data.utcOffset) ? data.utcOffset : '',
    timezone: data.timezone,
  }
}

/** How many units of `target` one unit of `base` buys (GET /currencies/rates). */
export async function fetchRate(
  base: string,
  target: string,
  signal: AbortSignal,
): Promise<number> {
  const { data } = await apiGet('/currencies/rates', { signal, params: { base, targets: target } })
  const rate = isRecord(data) && isRecord(data.rates) ? data.rates[target] : undefined
  if (!num(rate) || rate <= 0) throw invalid('the exchange rate')
  return rate
}

export async function fetchCountryGuide(code: string, signal: AbortSignal): Promise<CountryGuide> {
  const { data } = await apiGet(`/countries/${encodeURIComponent(code)}`, { signal })
  if (
    !isRecord(data) ||
    !str(data.code) ||
    !str(data.name) ||
    !Array.isArray(data.topDestinations) ||
    !Array.isArray(data.localFoods)
  ) {
    throw invalid('the country guide')
  }
  const currency = isRecord(data.currency) && str(data.currency.code) ? data.currency : null
  return {
    code: data.code,
    name: data.name,
    flagEmoji: str(data.flagEmoji) ? data.flagEmoji : null,
    continent: str(data.continent) ? data.continent : null,
    capital: str(data.capital) ? data.capital : null,
    currency:
      currency === null
        ? null
        : { code: String(currency.code), name: str(currency.name) ? currency.name : null },
    languages: Array.isArray(data.languages) ? data.languages.filter(str) : [],
    destinationCount: num(data.destinationCount) ? data.destinationCount : 0,
    topDestinations: data.topDestinations.flatMap((city): CountryGuideCity[] =>
      isRecord(city) && str(city.id) && str(city.name)
        ? [
            {
              id: city.id,
              name: city.name,
              population: num(city.population) ? city.population : null,
              isCapital: city.isCapital === true,
            },
          ]
        : [],
    ),
    localFoods: data.localFoods.flatMap((food): CountryGuideFood[] =>
      isRecord(food) && str(food.id) && str(food.name) && str(food.description)
        ? [
            {
              id: food.id,
              name: food.name,
              description: food.description,
              city:
                isRecord(food.city) && str(food.city.id) && str(food.city.name)
                  ? { id: food.city.id, name: food.city.name }
                  : null,
            },
          ]
        : [],
    ),
  }
}

export const useLocalTime = (slug: string | null) =>
  useApiData(slug === null ? null : `time:${slug}`, (signal) => fetchLocalTime(slug ?? '', signal))
export const useCountryGuide = (code: string | null) =>
  useApiData(code === null ? null : `country:${code}`, (signal) =>
    fetchCountryGuide(code ?? '', signal),
  )
export const useRate = (base: string | null, target: string | null) =>
  useApiData(base === null || target === null ? null : `rate:${base}:${target}`, (signal) =>
    fetchRate(base ?? '', target ?? '', signal),
  )
