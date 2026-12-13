import { fetchCountryCityPage, fetchDestinations } from '../destinations/api.ts'
import { ALL_COUNTRIES, normalizeText } from '../destinations/filtering.ts'
import type { CountryOption, Destination } from '../destinations/types.ts'
import type { CityImportance } from './lod.ts'

/**
 * The cities the map knows about, loaded country by country from the existing REST API.
 *
 * The backend has no "cities inside this rectangle" query, so the map asks for the
 * countries in view instead: GET /destinations?country=XX&sort=-population, 100 per page.
 * - Only countries the camera is looking at are requested, after the camera stops moving.
 * - Each country's pages are cached for the session; a city is stored once (by its id).
 * - At most two requests run at the same time; requests for countries that left the view
 *   are cancelled (AbortController).
 * - All 5,883 cities are never requested at once: a country's further pages are only
 *   fetched when the user zooms in on it.
 */

export interface MapCity extends Destination, CityImportance {}

export interface CountryRequest {
  code: string
  /** false: only the first page (the 100 largest cities); true: every page. */
  allPages: boolean
}

interface CountryState {
  loadedPages: number
  /** null until the first page has answered. */
  totalPages: number | null
  controller: AbortController | null
  /** Time of the last failure: the country is retried after RETRY_AFTER_MS, not in a loop. */
  failedAt: number | null
}

const MAX_CONCURRENT_REQUESTS = 2
const RETRY_AFTER_MS = 15_000
const MAP_PAGE_SIZE = 100

function isAbort(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError'
}

export class CityCatalog {
  private readonly cities = new Map<string, MapCity>()
  private readonly countries = new Map<string, CountryState>()
  /** Normalized capital name per country code (from GET /countries). */
  private readonly capitals = new Map<string, string>()
  private wanted: CountryRequest[] = []
  private active = 0
  private destroyed = false
  private readonly featuredController = new AbortController()
  private readonly onChange: () => void

  constructor(onChange: () => void) {
    this.onChange = onChange
  }

  /** All cities loaded so far. */
  all(): IterableIterator<MapCity> {
    return this.cities.values()
  }

  get(id: string): MapCity | null {
    return this.cities.get(id) ?? null
  }

  /** Cities of one country, in population order, as far as they are loaded. */
  citiesOf(code: string): MapCity[] {
    return [...this.cities.values()].filter((city) => city.countryCode === code)
  }

  isLoading(): boolean {
    return this.active > 0
  }

  /** Capital names come from GET /countries; cities already loaded are re-checked. */
  setCountries(options: CountryOption[]): void {
    this.capitals.clear()
    for (const option of options) {
      if (option.capital !== null) this.capitals.set(option.code, normalizeText(option.capital))
    }
    for (const city of this.cities.values()) city.isCapital = this.isCapital(city)
    this.onChange()
  }

  /** The curated featured destinations (12): shown from the continental view on. */
  loadFeatured(): void {
    fetchDestinations(
      { query: '', countryCode: ALL_COUNTRIES, page: 1 },
      this.featuredController.signal,
    ).then(
      (page) => {
        for (const destination of page.items) this.add(destination, null, true)
        this.onChange()
      },
      () => {
        // The featured markers are a bonus on the map: the search panel shows the error.
      },
    )
  }

  /**
   * Replaces the list of countries the map currently needs, most important first.
   * Requests for countries that are no longer needed are cancelled.
   */
  want(requests: CountryRequest[]): void {
    this.wanted = requests
    const wantedCodes = new Set(requests.map((request) => request.code))
    for (const [code, state] of this.countries) {
      if (state.controller !== null && !wantedCodes.has(code)) state.controller.abort()
    }
    this.pump()
  }

  destroy(): void {
    this.destroyed = true
    this.featuredController.abort()
    for (const state of this.countries.values()) state.controller?.abort()
  }

  /**
   * Approximation, stated openly: the list endpoint has no isCapital field, so a city counts
   * as the capital when its name matches the country's capital from GET /countries
   * ("Ankara", "Washington" ↔ "Washington, D.C."). The details panel shows the real flag.
   */
  private isCapital(city: Destination): boolean {
    const capital = this.capitals.get(city.countryCode)
    if (capital === undefined) return false
    const name = normalizeText(city.name)
    return name === capital || name.startsWith(`${capital},`) || name.startsWith(`${capital} `)
  }

  private add(destination: Destination, rank: number | null, isFeatured: boolean): void {
    const existing = this.cities.get(destination.id)
    if (existing !== undefined) {
      if (rank !== null)
        existing.rank = existing.rank === null ? rank : Math.min(existing.rank, rank)
      existing.isFeatured ||= isFeatured
      return
    }
    this.cities.set(destination.id, {
      ...destination,
      rank,
      isFeatured,
      isCapital: this.isCapital(destination),
    })
  }

  private stateOf(code: string): CountryState {
    let state = this.countries.get(code)
    if (state === undefined) {
      state = { loadedPages: 0, totalPages: null, controller: null, failedAt: null }
      this.countries.set(code, state)
    }
    return state
  }

  /** The next page to load, following the order of `wanted`; null when nothing is due. */
  private nextTask(): { code: string; page: number } | null {
    const now = Date.now()
    for (const request of this.wanted) {
      const state = this.stateOf(request.code)
      if (state.controller !== null) continue
      if (state.failedAt !== null && now - state.failedAt < RETRY_AFTER_MS) continue
      const complete = state.totalPages !== null && state.loadedPages >= state.totalPages
      if (complete) continue
      if (state.loadedPages === 0 || request.allPages) {
        return { code: request.code, page: state.loadedPages + 1 }
      }
    }
    return null
  }

  private pump(): void {
    while (!this.destroyed && this.active < MAX_CONCURRENT_REQUESTS) {
      const task = this.nextTask()
      if (task === null) return
      this.load(task.code, task.page)
    }
  }

  private load(code: string, page: number): void {
    const state = this.stateOf(code)
    const controller = new AbortController()
    state.controller = controller
    this.active++

    fetchCountryCityPage(code, page, controller.signal)
      .then(
        (result) => {
          result.items.forEach((destination, index) => {
            this.add(destination, (page - 1) * MAP_PAGE_SIZE + index, false)
          })
          state.loadedPages = page
          state.totalPages = result.meta.totalPages
          state.failedAt = null
          this.onChange()
        },
        (error: unknown) => {
          if (!isAbort(error) && !controller.signal.aborted) state.failedAt = Date.now()
        },
      )
      .finally(() => {
        if (state.controller === controller) state.controller = null
        this.active--
        this.pump()
      })
  }
}
