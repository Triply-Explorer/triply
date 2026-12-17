import { isRecord } from './guards.ts'
import type { ApiEnvelope, ApiErrorKind, QueryParams } from './types.ts'

/**
 * Where the REST API lives. In development "/api/v1" goes to the Vite dev server, which
 * forwards it to the backend (vite.config.ts). A deployed build can point elsewhere with
 * VITE_API_BASE_URL.
 */
export const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? '/api/v1').replace(/\/+$/, '')

/** Pause before the single automatic retry (see apiGet). */
export const RETRY_DELAY_MS = 800

/** A failed API request, with what the UI needs to choose a message. */
export class ApiError extends Error {
  readonly kind: ApiErrorKind
  /** HTTP status, or null when no response arrived. */
  readonly status: number | null
  /** Machine-readable backend code such as "DATABASE_UNAVAILABLE", when the body had one. */
  readonly code: string | null

  constructor(
    kind: ApiErrorKind,
    message: string,
    status: number | null = null,
    code: string | null = null,
  ) {
    super(message)
    this.name = 'ApiError'
    this.kind = kind
    this.status = status
    this.code = code
  }
}

function buildUrl(path: string, params: QueryParams = {}): string {
  const searchParams = new URLSearchParams()
  for (const [name, value] of Object.entries(params)) {
    if (value !== undefined) {
      searchParams.set(name, String(value))
    }
  }
  const queryString = searchParams.toString()
  return `${API_BASE_URL}${path}${queryString ? `?${queryString}` : ''}`
}

/** Reads the body as JSON without throwing on invalid JSON (returns undefined instead). */
async function readJson(response: Response, signal?: AbortSignal): Promise<unknown> {
  let text: string
  try {
    text = await response.text()
  } catch (error) {
    if (signal?.aborted) throw error
    throw new ApiError('network', 'The response could not be read', response.status)
  }
  if (text === '') return undefined
  try {
    return JSON.parse(text) as unknown
  } catch {
    return undefined
  }
}

/** One request: checks the HTTP status and the { success, data, meta } envelope. */
async function requestOnce(
  url: string,
  signal?: AbortSignal,
  init: RequestInit = {},
  allowEmpty = false,
): Promise<ApiEnvelope> {
  let response: Response
  try {
    response = await fetch(url, {
      ...init,
      headers: { Accept: 'application/json', ...(init.headers as Record<string, string>) },
      signal,
    })
  } catch (error) {
    // A cancelled request is not an error to show: pass the AbortError on unchanged.
    if (signal?.aborted) throw error
    throw new ApiError('network', 'The server could not be reached')
  }

  const body = await readJson(response, signal)

  if (!response.ok) {
    // Error bodies look like { success: false, message, code } (api-contract §2.3).
    const code = isRecord(body) && typeof body.code === 'string' ? body.code : null
    throw new ApiError(
      'http',
      `Request failed with status ${response.status}`,
      response.status,
      code,
    )
  }

  // 204 No Content (e.g. DELETE /favorites/:slug, POST /auth/logout).
  if (allowEmpty && (response.status === 204 || body === undefined)) {
    return { data: null, meta: undefined }
  }

  if (!isRecord(body) || body.success !== true || !('data' in body)) {
    throw new ApiError(
      'invalid-response',
      'The server sent an unexpected response',
      response.status,
    )
  }

  return { data: body.data, meta: body.meta }
}

/**
 * The shared database sometimes needs a moment to reconnect after being idle: the first
 * request then answers 503 DATABASE_UNAVAILABLE and the next one succeeds. Only that case
 * is retried; every other error is reported immediately.
 */
function isTemporaryDatabaseError(error: unknown): boolean {
  return error instanceof ApiError && error.status === 503 && error.code === 'DATABASE_UNAVAILABLE'
}

/** Waits `ms` milliseconds, or stops early (rejects) when the request is cancelled. */
function wait(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason as Error)
      return
    }
    const onAbort = () => {
      clearTimeout(timer)
      reject(signal?.reason as Error)
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

/**
 * GET request to the TRIPLY API. GET only reads data, so repeating it is safe: it is retried
 * once after a short pause when the database was temporarily unavailable. Other methods
 * (POST, PUT, PATCH, DELETE) must never be retried automatically and do not use this function.
 */
export async function apiGet(
  path: string,
  options: { params?: QueryParams; signal?: AbortSignal; token?: string } = {},
): Promise<ApiEnvelope> {
  const { params, signal, token } = options
  const url = buildUrl(path, params)
  const init: RequestInit =
    token === undefined ? {} : { headers: { Authorization: `Bearer ${token}` } }

  try {
    return await requestOnce(url, signal, init)
  } catch (error) {
    if (signal?.aborted || !isTemporaryDatabaseError(error)) {
      throw error
    }
    await wait(RETRY_DELAY_MS, signal)
    return requestOnce(url, signal, init) // second and last attempt: its error goes to the UI
  }
}

/**
 * POST, PUT, PATCH or DELETE request to the TRIPLY API. Never retried automatically (it may
 * change data). Sends the refresh cookie (credentials) and the header the backend's CSRF
 * check requires for /auth routes; a bearer token when given.
 */
export async function apiSend(
  method: 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  path: string,
  options: { body?: unknown; token?: string; signal?: AbortSignal } = {},
): Promise<ApiEnvelope> {
  const { body, token, signal } = options
  const headers: Record<string, string> = { 'X-Requested-With': 'XMLHttpRequest' }
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  if (token !== undefined) headers.Authorization = `Bearer ${token}`
  return requestOnce(
    buildUrl(path),
    signal,
    {
      method,
      headers,
      credentials: 'include',
      body: body === undefined ? undefined : JSON.stringify(body),
    },
    true,
  )
}

/** Turns anything thrown during a request into an ApiError for the UI. */
export function toApiError(error: unknown): ApiError {
  return error instanceof ApiError
    ? error
    : new ApiError('invalid-response', 'The response could not be processed')
}

/**
 * Uploads a file as the raw request body (POST /trips/:tripId/stops/:stopId/photos). Never
 * retried. The answer is the usual JSON envelope.
 */
export async function apiUpload(
  path: string,
  options: { body: Blob; contentType: string; token: string; signal?: AbortSignal },
): Promise<ApiEnvelope> {
  const { body, contentType, token, signal } = options
  return requestOnce(buildUrl(path), signal, {
    method: 'POST',
    headers: { 'Content-Type': contentType, Authorization: `Bearer ${token}` },
    body,
  })
}

/**
 * GET for a binary answer (a photo or a PDF). Errors are reported like apiGet's; the body of a
 * successful answer is returned as a Blob.
 */
export async function apiBlob(
  path: string,
  options: { token?: string; signal?: AbortSignal } = {},
): Promise<Blob> {
  const { token, signal } = options
  let response: Response
  try {
    response = await fetch(buildUrl(path), {
      headers: token === undefined ? {} : { Authorization: `Bearer ${token}` },
      signal,
    })
  } catch (error) {
    if (signal?.aborted) throw error
    throw new ApiError('network', 'The server could not be reached')
  }
  if (!response.ok) {
    const body = await readJson(response, signal)
    const code = isRecord(body) && typeof body.code === 'string' ? body.code : null
    throw new ApiError(
      'http',
      `Request failed with status ${response.status}`,
      response.status,
      code,
    )
  }
  return response.blob()
}

/** The full URL of an API path, for elements that load it themselves (<img src>, links). */
export function apiUrl(path: string): string {
  return buildUrl(path)
}
