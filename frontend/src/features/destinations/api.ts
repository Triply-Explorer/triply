import { ApiError, apiGet } from '../../lib/api/client.ts'
import { isPageMeta } from '../../lib/api/guards.ts'
import { ALL_COUNTRIES } from './filtering.ts'
import * as mockApi from './mockApi.ts'
import type {
  CountryOption,
  Destination,
  DestinationDetail,
  DestinationPage,
  DestinationSearch,
} from './types.ts'
import { isDestination, toCountryOption, toDestinationDetail } from './validation.ts'

/** Results per page for searches and country filters (the backend allows at most 100). */
export const PAGE_SIZE = 24

/**
 * Explicit, opt-in offline mode (VITE_USE_MOCK_API=true) for demos without the backend.
 * The app never switches to it on its own when a request fails.
 */
export const isMockApiEnabled = import.meta.env.VITE_USE_MOCK_API === 'true'

/** With no search text and no country, the page shows the curated featured destinations. */
export function isFeaturedSearch(
  search: Pick<DestinationSearch, 'query' | 'countryCode'>,
): boolean {
  return search.query === '' && search.countryCode === ALL_COUNTRIES
}

function invalidResponse(): ApiError {
  return new ApiError('invalid-response', 'The server sent destinations in an unexpected format')
}

/** GET /destinations: featured destinations, or one page of search / country results. */
export async function fetchDestinations(
  search: DestinationSearch,
  signal: AbortSignal,
): Promise<DestinationPage> {
  if (isMockApiEnabled) return mockApi.fetchDestinations(search)

  const featured = isFeaturedSearch(search)
  const { data, meta } = await apiGet('/destinations', {
    signal,
    params: {
      featured: featured ? 'true' : undefined,
      q: search.query === '' ? undefined : search.query,
      country: search.countryCode === ALL_COUNTRIES ? undefined : search.countryCode,
      page: search.page,
      limit: PAGE_SIZE,
    },
  })

  if (!Array.isArray(data) || !data.every(isDestination) || !isPageMeta(meta)) {
    throw invalidResponse()
  }
  return { items: data, meta }
}

/** The backend's maximum page size: the map loads a country's cities in pages of 100. */
export const MAP_PAGE_SIZE = 100

/**
 * GET /destinations?country=XX&sort=-population: one page of a country's destinations,
 * largest population first. The map uses the position in this order as the city's rank
 * (the list endpoint does not return the population itself).
 */
export async function fetchCountryCityPage(
  countryCode: string,
  page: number,
  signal: AbortSignal,
): Promise<DestinationPage> {
  if (isMockApiEnabled) return mockApi.fetchCountryCityPage(countryCode, page)

  const { data, meta } = await apiGet('/destinations', {
    signal,
    params: { country: countryCode, sort: '-population', page, limit: MAP_PAGE_SIZE },
  })
  if (!Array.isArray(data) || !data.every(isDestination) || !isPageMeta(meta)) {
    throw invalidResponse()
  }
  return { items: data, meta }
}

/** GET /countries?hasDestinations=true: every country that has at least one destination. */
export async function fetchCountryOptions(signal: AbortSignal): Promise<CountryOption[]> {
  if (isMockApiEnabled) return mockApi.fetchCountryOptions()

  const { data } = await apiGet('/countries', { signal, params: { hasDestinations: 'true' } })
  if (!Array.isArray(data)) throw invalidResponse()

  const options = data.map(toCountryOption)
  if (options.some((option) => option === null)) throw invalidResponse()
  return options.filter((option) => option !== null)
}

/** GET /destinations/:slug: everything the details panel shows. */
export async function fetchDestinationDetail(
  slug: string,
  signal: AbortSignal,
): Promise<DestinationDetail> {
  if (isMockApiEnabled) return mockApi.fetchDestinationDetail(slug)

  const { data } = await apiGet(`/destinations/${encodeURIComponent(slug)}`, { signal })
  const detail = toDestinationDetail(data)
  if (detail === null) throw invalidResponse()
  return detail
}

/** "Spin the globe" picks among this many of the largest destinations (well-known places). */
const SPIN_POOL_PAGES = 4
const SPIN_PAGE_SIZE = 100

/**
 * "Spin the globe": a random destination among the 400 most populous ones in the catalog, so
 * the globe lands on places people know (a uniform pick over ~5,900 cities mostly lands on
 * small towns). In offline mode, a random one of the bundled featured destinations.
 */
export async function fetchRandomDestination(signal?: AbortSignal): Promise<Destination> {
  if (isMockApiEnabled) {
    const { items } = await mockApi.fetchDestinations({
      query: '',
      countryCode: ALL_COUNTRIES,
      page: 1,
    })
    const pick = items[Math.floor(Math.random() * items.length)]
    if (pick === undefined) throw invalidResponse()
    return pick
  }
  const page = 1 + Math.floor(Math.random() * SPIN_POOL_PAGES)
  const { data } = await apiGet('/destinations', {
    signal,
    params: { sort: '-population', page, limit: SPIN_PAGE_SIZE },
  })
  const items = Array.isArray(data) ? data.filter(isDestination) : []
  const pick = items[Math.floor(Math.random() * items.length)]
  if (pick === undefined) throw invalidResponse()
  return pick
}
