import { lazy, Suspense } from 'react'

/** The AI itinerary view loads only when someone opens it from My Trips. */
const AiItineraryDialog = lazy(() => import('./AiItineraryDialog.tsx'))

export function AiItinerary({
  tripId,
  onClose,
  onRefine,
}: {
  tripId: string
  onClose: () => void
  onRefine: () => void
}) {
  return (
    <Suspense fallback={null}>
      <AiItineraryDialog tripId={tripId} onClose={onClose} onRefine={onRefine} />
    </Suspense>
  )
}
