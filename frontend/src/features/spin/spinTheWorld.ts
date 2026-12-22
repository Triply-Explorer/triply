import type { CountryInfo } from '../countries/api.ts'
import type { CountryOption, Destination } from '../destinations/types.ts'
import type { PlannerRequest } from '../trips/tripsContext.ts'

/**
 * Spin the World (Explore): the globe spins, stops on a random country and offers to plan a
 * trip there. The rules live here, free of React and Cesium, so they can be tested directly.
 */

export interface SpinCountry {
  code: string
  name: string
}

/** How many of the country's largest cities the result card suggests (and the draft starts with). */
export const SPIN_SUGGESTED_CITIES = 4

const COUNTRY_CODE = /^[A-Z]{2}$/
const CITY_ID = /^[a-z0-9][a-z0-9-]{0,99}$/

/**
 * The countries a spin may land on: those of TRIPLY's country list (GET /countries with
 * destinations) with a valid ISO code and a name, each once.
 */
export function spinnableCountries(options: readonly CountryOption[] | null): SpinCountry[] {
  const seen = new Set<string>()
  const result: SpinCountry[] = []
  for (const option of options ?? []) {
    if (typeof option !== 'object' || option === null) continue
    const code = typeof option.code === 'string' ? option.code : ''
    const name = typeof option.name === 'string' ? option.name.trim() : ''
    if (!COUNTRY_CODE.test(code) || name === '' || seen.has(code)) continue
    seen.add(code)
    result.push({ code, name })
  }
  return result
}

/**
 * A random spinnable country. `avoid` (the previous result) is skipped when another country
 * is available, so "Spin again" always moves on. `random` returns a number in [0, 1).
 */
export function pickSpinCountry(
  options: readonly CountryOption[] | null,
  { random = Math.random, avoid = null }: { random?: () => number; avoid?: string | null } = {},
): SpinCountry | null {
  const all = spinnableCountries(options)
  const pool = all.length > 1 ? all.filter((country) => country.code !== avoid) : all
  if (pool.length === 0) return null
  const index = Math.min(pool.length - 1, Math.max(0, Math.floor(random() * pool.length)))
  return pool[index] ?? null
}

/** The country's largest cities (the list is sorted by population), valid entries only, each once. */
export function suggestedCities(
  cities: readonly Destination[] | null | undefined,
  countryCode: string,
  limit = SPIN_SUGGESTED_CITIES,
): Destination[] {
  const seen = new Set<string>()
  const result: Destination[] = []
  for (const city of cities ?? []) {
    if (result.length >= limit) break
    if (
      typeof city?.id !== 'string' ||
      !CITY_ID.test(city.id) ||
      typeof city.name !== 'string' ||
      city.name.trim() === '' ||
      city.countryCode !== countryCode ||
      !Number.isFinite(city.latitude) ||
      !Number.isFinite(city.longitude) ||
      seen.has(city.id)
    ) {
      continue
    }
    seen.add(city.id)
    result.push(city)
  }
  return result
}

const numberFormat = new Intl.NumberFormat('en-US')

function listText(items: string[]): string {
  if (items.length <= 1) return items.join('')
  return `${items.slice(0, -1).join(', ')} and ${items.at(-1) ?? ''}`
}

/**
 * A short description built only from the catalog's facts (no invented text). Without facts
 * it falls back to a neutral sentence.
 */
export function describeSpinCountry(
  country: SpinCountry,
  info: CountryInfo | null,
  languages: string[] = [],
): string {
  if (info === null) return `The globe chose ${country.name}. Plan a trip and make it yours.`
  const sentences: string[] = []
  sentences.push(
    info.continent === null
      ? `${country.name} is waiting to be explored.`
      : `${country.name} lies in ${info.continent}.`,
  )
  const details: string[] = []
  if (info.capital !== null) details.push(`its capital is ${info.capital}`)
  if (languages.length > 0) details.push(`people speak ${listText(languages.slice(0, 2))}`)
  if (info.currency !== null) {
    details.push(`you pay in ${info.currency.name ?? info.currency.code}`)
  }
  if (details.length > 0) {
    const text = listText(details)
    sentences.push(`${text.charAt(0).toUpperCase()}${text.slice(1)}.`)
  }
  if (info.destinationCount > 0) {
    sentences.push(
      `TRIPLY knows ${numberFormat.format(info.destinationCount)} ${
        info.destinationCount === 1 ? 'destination' : 'destinations'
      } here.`,
    )
  }
  return sentences.join(' ')
}

/**
 * "Plan This Trip": a new-trip draft for the country, starting with the suggested cities as
 * its (editable) destinations. Only fills the existing planner; nothing is saved.
 */
export function spinTripRequest(
  country: SpinCountry,
  cities: readonly Pick<Destination, 'id' | 'name'>[],
): PlannerRequest {
  return {
    kind: 'create',
    country: { code: country.code, name: country.name },
    cities: cities.map(({ id, name }) => ({ id, name })),
  }
}

// ---- Spin state -----------------------------------------------------------------------------

export type SpinState =
  | { phase: 'idle' }
  | { phase: 'spinning'; country: SpinCountry }
  | { phase: 'result'; country: SpinCountry }
  | { phase: 'error'; message: string }

export const SPIN_IDLE: SpinState = { phase: 'idle' }

export const NO_COUNTRY_MESSAGE =
  'The globe has no countries to choose from yet. Please try again in a moment.'

export interface Spinner {
  readonly state: SpinState
  /** Starts a spin; ignored (returns false) while one is running. */
  spin: (options: readonly CountryOption[] | null) => boolean
  /** Closes the result (or error); a spin that is still running ends without a result. */
  reset: () => void
}

/**
 * One spin at a time: the country is chosen first (the globe needs to know where to stop),
 * the globe turns, and only then is the result shown. Extra clicks during a spin are ignored.
 */
export function createSpinner({
  spinTo,
  onChange,
  random,
}: {
  spinTo: (code: string) => Promise<void>
  onChange: (state: SpinState) => void
  random?: () => number
}): Spinner {
  let state: SpinState = SPIN_IDLE
  let running = false
  let token = 0
  const set = (next: SpinState) => {
    state = next
    onChange(next)
  }
  return {
    get state() {
      return state
    },
    spin(options) {
      if (running) return false
      const previous = state.phase === 'result' ? state.country.code : null
      const country = pickSpinCountry(options, { random, avoid: previous })
      if (country === null) {
        set({ phase: 'error', message: NO_COUNTRY_MESSAGE })
        return false
      }
      running = true
      const current = ++token
      set({ phase: 'spinning', country })
      const land = () => {
        // A spin that was reset meanwhile neither shows its result nor unlocks a newer spin.
        if (current !== token) return
        running = false
        set({ phase: 'result', country })
      }
      // A globe that fails to animate still lands: the result matters more than the motion.
      spinTo(country.code).then(land, land)
      return true
    },
    reset() {
      token++
      running = false
      set(SPIN_IDLE)
    },
  }
}
