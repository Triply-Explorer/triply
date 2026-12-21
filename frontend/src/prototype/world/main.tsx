import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/plus-jakarta-sans'
import '@fontsource-variable/fraunces'
import '../../styles/index.css'
import '../../features/trips/pages/midnight.css'
import { WorldPrototype } from './WorldPrototype.tsx'

// The prototype is a scrolling page, unlike the app (see world.css).
document.documentElement.classList.add('w-page')

/** Entry of /prototype-world.html: through the clouds into the city, five doors onto the trip. */
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <WorldPrototype />
  </StrictMode>,
)
