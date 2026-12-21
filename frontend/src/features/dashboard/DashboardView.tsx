import { useEffect } from 'react'
import type { DashboardSection } from '../../app/experience.ts'
import type { CountryOption, Destination } from '../destinations/types.ts'
import { SavedPage } from '../favorites/SavedPage.tsx'
import { MyTripsPage } from '../trips/pages/MyTripsPage.tsx'
import { InvitePage } from '../trips/sharing/InvitePage.tsx'
import { TripJourneyPage } from '../trips/journey/TripJourneyPage.tsx'
import { withViewTransition } from '../trips/pages/midnightMotion.ts'
import { useTrips } from '../trips/tripsContext.ts'
import { GamesPage } from '../games/GamesPage.tsx'
import { MyWorldPage } from '../world/MyWorldPage.tsx'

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
  /** Countries for the passport's "add a stamp" list (My World). */
  countries: CountryOption[]
  /** ?view=invite: the invitation page. */
  invite: boolean
  /** True only after the My Trips transition overlay has fully faded away. */
  transitionComplete: boolean
  /** After accepting an invitation: opens the trip in place of the invitation page. */
  onJoinedTrip: (tripId: string) => void
}

/**
 * The personal pages behind "My Trips", "My World" and the saved places: full-screen pages
 * over the (still mounted) globe, so Explore and the Earth are left exactly as they are.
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
  invite,
  transitionComplete,
  onJoinedTrip,
}: DashboardViewProps) {
  const trips = useTrips()
  // Opening a page moves keyboard and screen reader focus to its heading.
  useEffect(() => {
    document.getElementById(`dashboard-${section}-title`)?.focus({ preventScroll: true })
  }, [section, tripId, invite])

  if (invite) {
    return (
      <InvitePage
        onOpenTrip={(id) => {
          onSelectTrip(id)
          onJoinedTrip(id)
        }}
        onMyTrips={onCloseTrip}
        onExplore={onExplore}
      />
    )
  }
  if (section === 'games') return <GamesPage />
  if (section === 'saved') {
    return <SavedPage onOpenDestination={onOpenDestination} onExplore={onExplore} />
  }
  if (section === 'world') {
    return (
      <MyWorldPage
        countries={countries}
        onOpenTrip={(id) => {
          onSelectTrip(id)
          onOpenTrip(id)
        }}
        onPlanTrip={() => trips.openPlanner({ kind: 'create' })}
      />
    )
  }
  // Between a trip card and its page, the card's photo morphs into the hero.
  if (tripId !== null) {
    return (
      <TripJourneyPage
        key={tripId}
        tripId={tripId}
        onBack={() => withViewTransition(onCloseTrip)}
      />
    )
  }
  return (
    <MyTripsPage
      transitionComplete={transitionComplete}
      onExplore={onExplore}
      onOpenTrip={(id) => {
        onSelectTrip(id)
        withViewTransition(() => onOpenTrip(id))
      }}
    />
  )
}
