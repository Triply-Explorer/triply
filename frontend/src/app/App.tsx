import { AuthProvider } from '../features/auth/AuthProvider.tsx'
import { FavoritesProvider } from '../features/favorites/FavoritesProvider.tsx'
import ExperiencePage from '../pages/ExperiencePage.tsx'

/** TRIPLY: one page, four screens (HOME, Explore, dashboard, destination) around one Earth. */
function App() {
  return (
    <AuthProvider>
      <FavoritesProvider>
        <main>
          <ExperiencePage />
        </main>
      </FavoritesProvider>
    </AuthProvider>
  )
}

export default App
