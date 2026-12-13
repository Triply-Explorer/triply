import { useApiData } from '../../../lib/api/useApiData.ts'
import { fetchDestinationDetail } from '../api.ts'

/** Full details of the selected destination (null = nothing selected, nothing loaded). */
export function useDestinationDetail(destinationId: string | null) {
  return useApiData(destinationId, (signal) =>
    // Only called while destinationId is not null (a null key loads nothing).
    fetchDestinationDetail(destinationId ?? '', signal),
  )
}
