import { ApiError, apiBlob, apiGet, apiSend, apiUpload } from '../../lib/api/client.ts'
import { isRecord } from '../../lib/api/guards.ts'

/** A postcard to past me: at most one per stamped country (GET /users/me/postcards). */
export interface Postcard {
  countryCode: string
  note: string
  hasPhoto: boolean
  /** Last change (ISO 8601); a new value means a new photo too. */
  updatedAt: string
}

/** The longest note, in characters as a person counts them (an emoji is one). */
export const MAX_POSTCARD_NOTE = 280
export const noteLength = (value: string) => [...value].length
/** What the API accepts as a photo (the same rule as trip stop photos). */
export const POSTCARD_PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp']
export const MAX_POSTCARD_PHOTO_BYTES = 3 * 1024 * 1024

/** The title of every postcard to past me. */
export const postcardTitle = (country: string) => `Dear me, before ${country}`

const path = (code: string) => `/users/me/postcards/${encodeURIComponent(code)}`

function toPostcard(value: unknown): Postcard {
  if (
    !isRecord(value) ||
    typeof value.countryCode !== 'string' ||
    typeof value.note !== 'string' ||
    typeof value.updatedAt !== 'string'
  ) {
    throw new ApiError('invalid-response', 'The server sent a postcard in an unexpected format')
  }
  return {
    countryCode: value.countryCode,
    note: value.note,
    hasPhoto: value.hasPhoto === true,
    updatedAt: value.updatedAt,
  }
}

/** GET /users/me/postcards */
export async function fetchPostcards(token: string, signal?: AbortSignal): Promise<Postcard[]> {
  const { data } = await apiGet('/users/me/postcards', { token, signal })
  if (!Array.isArray(data)) {
    throw new ApiError('invalid-response', 'The server sent the postcards in an unexpected format')
  }
  return data.map(toPostcard)
}

/** PUT /users/me/postcards/:code: writes or rewrites the note. */
export async function putPostcard(token: string, code: string, note: string): Promise<Postcard> {
  const { data } = await apiSend('PUT', path(code), { token, body: { note } })
  return toPostcard(data)
}

/** POST /users/me/postcards/:code/photo: the raw image; replaces any earlier photo. */
export async function uploadPostcardPhoto(
  token: string,
  code: string,
  photo: File,
): Promise<Postcard> {
  const { data } = await apiUpload(`${path(code)}/photo`, {
    body: photo,
    contentType: photo.type,
    token,
  })
  return toPostcard(data)
}

/** DELETE /users/me/postcards/:code/photo: the postcard without its photo. */
export async function deletePostcardPhoto(token: string, code: string): Promise<Postcard> {
  const { data } = await apiSend('DELETE', `${path(code)}/photo`, { token })
  return toPostcard(data)
}

/** GET /users/me/postcards/:code/photo */
export function fetchPostcardPhoto(token: string, code: string, signal?: AbortSignal) {
  return apiBlob(`${path(code)}/photo`, { token, signal })
}
