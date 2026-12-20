import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
// Plus Jakarta Sans, self-hosted (no font CDN request): SIL Open Font License 1.1.
import '@fontsource-variable/plus-jakarta-sans'
// Fraunces (display headings of the trip journey), self-hosted: SIL Open Font License 1.1.
import '@fontsource-variable/fraunces'
import './styles/index.css'
import App from './app/App.tsx'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
