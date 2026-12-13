import { useApiData } from '../../../lib/api/useApiData.ts'
import { fetchCountryOptions } from '../api.ts'

/** Country options for the filter, loaded once when the page opens. */
export function useCountries() {
  return useApiData('countries', fetchCountryOptions)
}
