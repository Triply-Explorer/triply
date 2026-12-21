import { PlaneCursor } from '../components/brand/PlaneCursor.tsx'
import { AuthProvider } from '../features/auth/AuthProvider.tsx'
import { FavoritesProvider } from '../features/favorites/FavoritesProvider.tsx'
import { PassportProvider } from '../features/passport/PassportProvider.tsx'
import { TripsProvider } from '../features/trips/TripsProvider.tsx'
import ExperiencePage from '../pages/ExperiencePage.tsx'
import SharedTripPage from '../pages/SharedTripPage.tsx'
import { sharedTokenFromPath } from '../pages/sharedPath.ts'

/**
 * TRIPLY: one page, four screens (HOME, Explore, dashboard, destination) around one Earth.
 * /shared/<token> is the exception: the public, read-only page of a shared trip.
 */
function App() {
  const sharedToken = sharedTokenFromPath(window.location.pathname)
  if (sharedToken !== null) {
    return (
      <main>
        <SharedTripPage token={sharedToken} />
      </main>
    )
  }
  return (
    <AuthProvider>
      <FavoritesProvider>
        <TripsProvider>
          <PassportProvider>
            <main>
              <ExperiencePage />
            </main>
            <PlaneCursor />
          </PassportProvider>
        </TripsProvider>
      </FavoritesProvider>
    </AuthProvider>
  )
}

export default App
