// Shapes shared by every TRIPLY REST API response (backend/docs/api-contract.md §2 and §6.5).

/** Pagination metadata of list endpoints such as GET /destinations. */
export interface PageMeta {
  page: number
  limit: number
  total: number
  totalPages: number
}

/** The two parts of a successful response, before the feature code validates them. */
export interface ApiEnvelope {
  data: unknown
  meta: unknown
}

/** Query string values. `undefined` values are left out of the URL. */
export type QueryParams = Record<string, string | number | undefined>

/** Where a request failed: no response at all, an HTTP error status, or an unexpected body. */
export type ApiErrorKind = 'network' | 'http' | 'invalid-response'
