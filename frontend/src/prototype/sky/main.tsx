import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/plus-jakarta-sans'
import '@fontsource-variable/fraunces'
import '../../styles/index.css'
import '../../features/trips/pages/midnight.css'
import { SkyPrototype } from './SkyPrototype.tsx'

/** Entry of /prototype-sky.html: the aircraft above the clouds and its windows, on their own. */
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <SkyPrototype />
  </StrictMode>,
)
