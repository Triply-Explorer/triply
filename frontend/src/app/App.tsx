import { PlaneCursor } from '../components/brand/PlaneCursor.tsx'
import { AuthProvider } from '../features/auth/AuthProvider.tsx'
import { FavoritesProvider } from '../features/favorites/FavoritesProvider.tsx'
import { PassportProvider } from '../features/passport/PassportProvider.tsx'
import { TripsProvider } from '../features/trips/TripsProvider.tsx'
import ExperiencePage from '../pages/ExperiencePage.tsx'

/** TRIPLY: one page, four screens (HOME, Explore, dashboard, destination) around one Earth. */
function App() {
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
