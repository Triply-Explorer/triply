import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/plus-jakarta-sans'
import '@fontsource-variable/fraunces'
import '../../styles/index.css'
import '../../features/trips/pages/midnight.css'
import { CabinPrototype } from './CabinPrototype.tsx'

/** Entry of /prototype-cabin.html: the cabin opening and its windows, on their own. */
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <CabinPrototype />
  </StrictMode>,
)
