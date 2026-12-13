// Types for the environment variables read through import.meta.env (see .env.example).
// Only variables prefixed with VITE_ reach the browser, so never put secrets in them.
interface ImportMetaEnv {
  /** Base URL of the TRIPLY REST API, e.g. "/api/v1" (default) or "https://api.example.com/api/v1". */
  readonly VITE_API_BASE_URL?: string
  /** "true" switches the Explore page to the bundled sample data (offline demos only). */
  readonly VITE_USE_MOCK_API?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
