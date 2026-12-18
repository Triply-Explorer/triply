import { useEffect } from 'react'
import type { DashboardSection } from '../../app/experience.ts'
import type { CountryOption, Destination } from '../destinations/types.ts'
import { SavedPage } from '../favorites/SavedPage.tsx'
import { MyTripsPage } from '../trips/pages/MyTripsPage.tsx'
import { TripDetailsPage } from '../trips/pages/TripDetailsPage.tsx'
import { withViewTransition } from '../trips/pages/midnightMotion.ts'

interface DashboardViewProps {
  section: DashboardSection
  /** My trips: the trip whose details page is open, otherwise null. */
  tripId: string | null
  onOpenTrip: (tripId: string) => void
  onCloseTrip: () => void
  onOpenDestination: (destination: Destination) => void
  onExplore: () => void
  /** Makes a trip's route glow brightest on the globe. */
  onSelectTrip: (tripId: string) => void
  /** Countries for the passport's "add a stamp" list. */
  countries: CountryOption[]
}

/**
 * The personal pages behind "My trips" and "Saved": full-screen pages over the (still
 * mounted) globe, so Explore and the Earth are left exactly as they are.
 */
export function DashboardView({
  section,
  tripId,
  onOpenTrip,
  onCloseTrip,
  onOpenDestination,
  onExplore,
  onSelectTrip,
  countries,
}: DashboardViewProps) {
  // Opening a page moves keyboard and screen reader focus to its heading.
  useEffect(() => {
    document.getElementById(`dashboard-${section}-title`)?.focus({ preventScroll: true })
  }, [section, tripId])

  if (section === 'saved') {
    return <SavedPage onOpenDestination={onOpenDestination} onExplore={onExplore} />
  }
  // Between a trip card and its page, the card's photo morphs into the hero.
  if (tripId !== null) {
    return (
      <TripDetailsPage
        key={tripId}
        tripId={tripId}
        onBack={() => withViewTransition(onCloseTrip)}
      />
    )
  }
  return (
    <MyTripsPage
      countries={countries}
      onOpenTrip={(id) => {
        onSelectTrip(id)
        withViewTransition(() => onOpenTrip(id))
      }}
    />
  )
}
