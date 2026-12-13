import { useApiData } from '../../../lib/api/useApiData.ts'
import { fetchDestinations } from '../api.ts'
import type { DestinationSearch } from '../types.ts'

/** The destinations for a search; a new search cancels the previous request. */
export function useDestinations(search: DestinationSearch) {
  const requestKey = JSON.stringify([search.query, search.countryCode, search.page])
  return useApiData(requestKey, (signal) => fetchDestinations(search, signal))
}
