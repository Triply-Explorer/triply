import { ApiError, apiGet, apiSend } from '../../lib/api/client.ts'
import type { Destination } from '../destinations/types.ts'
import { isDestination } from '../destinations/validation.ts'

/** The backend allows at most 100 per page; a user's saved list fits in one page here. */
const FAVORITES_LIMIT = 100

/** GET /favorites: the user's saved destinations, newest first. */
export async function fetchFavorites(token: string, signal?: AbortSignal): Promise<Destination[]> {
  const { data } = await apiGet('/favorites', {
    token,
    signal,
    params: { page: 1, limit: FAVORITES_LIMIT },
  })
  if (!Array.isArray(data) || !data.every(isDestination)) {
    throw new ApiError('invalid-response', 'The server sent favorites in an unexpected format')
  }
  return data
}

/** PUT /favorites/:slug (idempotent: 201 added, 200 already saved). */
export async function addFavorite(token: string, slug: string): Promise<void> {
  await apiSend('PUT', `/favorites/${encodeURIComponent(slug)}`, { token })
}

/** DELETE /favorites/:slug (idempotent: 204). */
export async function removeFavorite(token: string, slug: string): Promise<void> {
  await apiSend('DELETE', `/favorites/${encodeURIComponent(slug)}`, { token })
}
