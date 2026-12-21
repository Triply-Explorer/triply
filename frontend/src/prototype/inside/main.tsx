import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/plus-jakarta-sans'
import '@fontsource-variable/fraunces'
import '../../styles/index.css'
import '../../features/trips/pages/midnight.css'
import { InsidePrototype } from './InsidePrototype.tsx'

/** Entry of /prototype-inside.html: inside the cabin, five windows onto the trip. */
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <InsidePrototype />
  </StrictMode>,
)
