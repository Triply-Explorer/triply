import { ApiError } from '../../lib/api/client.ts'
import destinationsData from '../../mocks/destinations.json'
import { filterDestinations, getCountryOptions } from './filtering.ts'
import type {
  CountryOption,
  Destination,
  DestinationDetail,
  DestinationPage,
  DestinationSearch,
} from './types.ts'

// Offline stand-in for the API, used only when VITE_USE_MOCK_API=true.
// The bundled sample has 12 cities and no time zone, region or population data.

const MOCK_PAGE_SIZE = 24
const MAP_PAGE_SIZE = 100
const destinations: Destination[] = destinationsData

export function fetchDestinations(search: DestinationSearch): Promise<DestinationPage> {
  const matches = filterDestinations(destinations, search.query, search.countryCode)
  const totalPages = Math.ceil(matches.length / MOCK_PAGE_SIZE)
  const start = (search.page - 1) * MOCK_PAGE_SIZE

  return Promise.resolve({
    items: matches.slice(start, start + MOCK_PAGE_SIZE),
    meta: { page: search.page, limit: MOCK_PAGE_SIZE, total: matches.length, totalPages },
  })
}

/** One country's destinations; the sample has no population data, so the order is by name. */
export function fetchCountryCityPage(countryCode: string, page: number): Promise<DestinationPage> {
  const matches = filterDestinations(destinations, '', countryCode)
  const start = (page - 1) * MAP_PAGE_SIZE
  return Promise.resolve({
    items: matches.slice(start, start + MAP_PAGE_SIZE),
    meta: {
      page,
      limit: MAP_PAGE_SIZE,
      total: matches.length,
      totalPages: Math.ceil(matches.length / MAP_PAGE_SIZE),
    },
  })
}

export function fetchCountryOptions(): Promise<CountryOption[]> {
  return Promise.resolve(getCountryOptions(destinations))
}

export function fetchDestinationDetail(slug: string): Promise<DestinationDetail> {
  const destination = destinations.find((item) => item.id === slug)
  if (destination === undefined) {
    return Promise.reject(
      new ApiError('http', 'Destination not found', 404, 'DESTINATION_NOT_FOUND'),
    )
  }
  // Unknown in the sample data, so null (the panel hides these rows) rather than invented.
  return Promise.resolve({
    ...destination,
    localName: null,
    adminRegion: null,
    timezone: null,
    population: null,
    isCapital: null,
  })
}
