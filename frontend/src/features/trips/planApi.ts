import { ApiError, apiBlob, apiGet, apiSend, apiUpload } from '../../lib/api/client.ts'
import { isRecord } from '../../lib/api/guards.ts'

/**
 * The day-by-day itinerary, stop photos, members, invitations, share link and PDF of a trip
 * (backend/docs/api-contract.md §7.6–§7.9). Answers are checked for the fields the UI reads.
 */

/** The signed-in user's role as the itinerary API sends it (api-contract §7.8). */
export type PlanRole = 'OWNER' | 'EDITOR' | 'VIEWER'

export interface StopPhoto {
  id: string
  contentType: string
  byteSize: number
  createdAt: string
}

export interface TripStop {
  id: string
  dayNumber: number
  position: number
  name: string
  note: string | null
  startTime: string | null
  address: string | null
  latitude: number | null
  longitude: number | null
  /** The trip city (TripPlanCity.id) this stop is in, or null. */
  destinationId: string | null
  photos: StopPhoto[]
}

export interface TripDay {
  dayNumber: number
  date: string
  stops: TripStop[]
}

export interface TripPlanCity {
  /** Trip–city link id (used to reorder and remove). */
  id: string
  /** Destination slug. */
  cityId: string
  name: string
  country: string
  countryCode: string
  latitude: number
  longitude: number
}

/** GET /trips/:tripId */
export interface TripPlan {
  id: string
  name: string
  startDate: string
  endDate: string
  role: PlanRole
  owner: { displayName: string }
  destinations: TripPlanCity[]
  days: TripDay[]
}

/** GET /shared/:token: the same trip, read-only, without ids of people. */
export type SharedTripPlan = Omit<TripPlan, 'id' | 'role'>

export type MemberRole = 'EDITOR' | 'VIEWER'

export interface TripMember {
  userId: string
  displayName: string
  role: MemberRole
  email?: string
}

export interface TripMembers {
  owner: { userId: string; displayName: string; email?: string }
  members: TripMember[]
  invitations: { id: string; email: string; role: MemberRole; createdAt: string }[]
}

export interface MyInvitation {
  id: string
  role: MemberRole
  invitedBy: { displayName: string }
  trip: { id: string; name: string; startDate: string; endDate: string; cities: string[] }
}

export interface StopInput {
  dayNumber: number
  name: string
  note?: string | null
  startTime?: string | null
  destinationId?: string | null
  /** From place search; sent together or not at all. */
  address?: string | null
  latitude?: number | null
  longitude?: number | null
}

function invalid(): ApiError {
  return new ApiError('invalid-response', 'The server sent the trip plan in an unexpected format')
}

const isString = (value: unknown): value is string => typeof value === 'string'
const isNullableString = (value: unknown): value is string | null =>
  value === null || isString(value)
const isNullableNumber = (value: unknown): value is number | null =>
  value === null || typeof value === 'number'

function toPhoto(value: unknown): StopPhoto {
  if (!isRecord(value) || !isString(value.id) || !isString(value.contentType)) throw invalid()
  return {
    id: value.id,
    contentType: value.contentType,
    byteSize: typeof value.byteSize === 'number' ? value.byteSize : 0,
    createdAt: isString(value.createdAt) ? value.createdAt : '',
  }
}

function toStop(value: unknown): TripStop {
  if (
    !isRecord(value) ||
    !isString(value.id) ||
    typeof value.dayNumber !== 'number' ||
    typeof value.position !== 'number' ||
    !isString(value.name) ||
    !isNullableString(value.note) ||
    !isNullableString(value.startTime) ||
    !isNullableString(value.address) ||
    !isNullableNumber(value.latitude) ||
    !isNullableNumber(value.longitude) ||
    !isNullableString(value.destinationId) ||
    !Array.isArray(value.photos)
  ) {
    throw invalid()
  }
  return {
    id: value.id,
    dayNumber: value.dayNumber,
    position: value.position,
    name: value.name,
    note: value.note,
    startTime: value.startTime,
    address: value.address,
    latitude: value.latitude,
    longitude: value.longitude,
    destinationId: value.destinationId,
    photos: value.photos.map(toPhoto),
  }
}

function toDay(value: unknown): TripDay {
  if (
    !isRecord(value) ||
    typeof value.dayNumber !== 'number' ||
    !isString(value.date) ||
    !Array.isArray(value.stops)
  ) {
    throw invalid()
  }
  return { dayNumber: value.dayNumber, date: value.date, stops: value.stops.map(toStop) }
}

function toCity(value: unknown): TripPlanCity {
  if (
    !isRecord(value) ||
    !isString(value.id) ||
    !isString(value.cityId) ||
    !isString(value.name) ||
    !isString(value.country) ||
    !isString(value.countryCode) ||
    typeof value.latitude !== 'number' ||
    typeof value.longitude !== 'number'
  ) {
    throw invalid()
  }
  return {
    id: value.id,
    cityId: value.cityId,
    name: value.name,
    country: value.country,
    countryCode: value.countryCode,
    latitude: value.latitude,
    longitude: value.longitude,
  }
}

function toShared(value: unknown): SharedTripPlan {
  if (
    !isRecord(value) ||
    !isString(value.name) ||
    !isString(value.startDate) ||
    !isString(value.endDate) ||
    !isRecord(value.owner) ||
    !isString(value.owner.displayName) ||
    !Array.isArray(value.destinations) ||
    !Array.isArray(value.days)
  ) {
    throw invalid()
  }
  return {
    name: value.name,
    startDate: value.startDate,
    endDate: value.endDate,
    owner: { displayName: value.owner.displayName },
    destinations: value.destinations.map(toCity),
    days: value.days.map(toDay),
  }
}

const ROLES: readonly string[] = ['OWNER', 'EDITOR', 'VIEWER']

function toPlan(value: unknown): TripPlan {
  const shared = toShared(value)
  if (
    !isRecord(value) ||
    !isString(value.id) ||
    !isString(value.role) ||
    !ROLES.includes(value.role)
  ) {
    throw invalid()
  }
  return { ...shared, id: value.id, role: value.role as PlanRole }
}

const tripPath = (tripId: string) => `/trips/${encodeURIComponent(tripId)}`

export async function fetchTripPlan(
  token: string,
  tripId: string,
  signal?: AbortSignal,
): Promise<TripPlan> {
  const { data } = await apiGet(tripPath(tripId), { token, signal })
  return toPlan(data)
}

export async function updateTripDetails(
  token: string,
  tripId: string,
  changes: { name?: string; startDate?: string; endDate?: string },
): Promise<void> {
  await apiSend('PUT', tripPath(tripId), { token, body: changes })
}

export async function deleteTrip(token: string, tripId: string): Promise<void> {
  await apiSend('DELETE', tripPath(tripId), { token })
}

export async function reorderCities(
  token: string,
  tripId: string,
  destinationIds: string[],
): Promise<void> {
  await apiSend('PUT', `${tripPath(tripId)}/destinations/order`, {
    token,
    body: { destinationIds },
  })
}

export async function removeCity(
  token: string,
  tripId: string,
  destinationId: string,
): Promise<void> {
  await apiSend('DELETE', `${tripPath(tripId)}/destinations/${encodeURIComponent(destinationId)}`, {
    token,
  })
}

export async function addStop(token: string, tripId: string, stop: StopInput): Promise<void> {
  await apiSend('POST', `${tripPath(tripId)}/stops`, { token, body: stop })
}

export async function updateStop(
  token: string,
  tripId: string,
  stopId: string,
  changes: Partial<StopInput>,
): Promise<void> {
  await apiSend('PATCH', `${tripPath(tripId)}/stops/${encodeURIComponent(stopId)}`, {
    token,
    body: changes,
  })
}

export async function deleteStop(token: string, tripId: string, stopId: string): Promise<void> {
  await apiSend('DELETE', `${tripPath(tripId)}/stops/${encodeURIComponent(stopId)}`, { token })
}

export async function reorderDay(
  token: string,
  tripId: string,
  dayNumber: number,
  stopIds: string[],
): Promise<void> {
  await apiSend('PUT', `${tripPath(tripId)}/days/${dayNumber}/order`, { token, body: { stopIds } })
}

export const photoPath = (tripId: string, stopId: string, photoId: string) =>
  `${tripPath(tripId)}/stops/${encodeURIComponent(stopId)}/photos/${encodeURIComponent(photoId)}`

export async function uploadStopPhoto(
  token: string,
  tripId: string,
  stopId: string,
  file: Blob,
): Promise<void> {
  await apiUpload(`${tripPath(tripId)}/stops/${encodeURIComponent(stopId)}/photos`, {
    token,
    body: file,
    contentType: file.type,
  })
}

export async function deleteStopPhoto(
  token: string,
  tripId: string,
  stopId: string,
  photoId: string,
): Promise<void> {
  await apiSend('DELETE', photoPath(tripId, stopId, photoId), { token })
}

/**
 * The answer as a PDF file, or a thrown ApiError: an error page, JSON or anything else that is
 * not a PDF is never handed to saveBlob, so a download is always a real, openable PDF.
 */
export async function asPdf(blob: Blob): Promise<Blob> {
  const head = new Uint8Array(await blob.slice(0, 5).arrayBuffer())
  const isPdf = String.fromCharCode(...head) === '%PDF-'
  if (!isPdf || !/^application\/pdf\b/.test(blob.type)) {
    throw new ApiError('invalid-response', 'The server did not send a PDF')
  }
  return blob.type === 'application/pdf' ? blob : new Blob([blob], { type: 'application/pdf' })
}

export async function downloadTripPdf(token: string, tripId: string): Promise<Blob> {
  return asPdf(await apiBlob(`${tripPath(tripId)}/pdf`, { token }))
}

// ---- People ------------------------------------------------------------------------------

function toMembers(value: unknown): TripMembers {
  if (
    !isRecord(value) ||
    !isRecord(value.owner) ||
    !Array.isArray(value.members) ||
    !Array.isArray(value.invitations)
  ) {
    throw invalid()
  }
  return value as unknown as TripMembers
}

export async function fetchMembers(
  token: string,
  tripId: string,
  signal?: AbortSignal,
): Promise<TripMembers> {
  const { data } = await apiGet(`${tripPath(tripId)}/members`, { token, signal })
  return toMembers(data)
}

export async function inviteMember(
  token: string,
  tripId: string,
  email: string,
  role: MemberRole,
): Promise<void> {
  await apiSend('POST', `${tripPath(tripId)}/invitations`, { token, body: { email, role } })
}

export async function revokeInvitation(
  token: string,
  tripId: string,
  invitationId: string,
): Promise<void> {
  await apiSend('DELETE', `${tripPath(tripId)}/invitations/${encodeURIComponent(invitationId)}`, {
    token,
  })
}

export async function changeMemberRole(
  token: string,
  tripId: string,
  userId: string,
  role: MemberRole,
): Promise<void> {
  await apiSend('PATCH', `${tripPath(tripId)}/members/${encodeURIComponent(userId)}`, {
    token,
    body: { role },
  })
}

/** The owner removes a member, or a member removes themselves (leaves the trip). */
export async function removeMember(token: string, tripId: string, userId: string): Promise<void> {
  await apiSend('DELETE', `${tripPath(tripId)}/members/${encodeURIComponent(userId)}`, { token })
}

export async function fetchMyInvitations(
  token: string,
  signal?: AbortSignal,
): Promise<MyInvitation[]> {
  const { data } = await apiGet('/users/me/invitations', { token, signal })
  if (!Array.isArray(data)) throw invalid()
  return data.filter(
    (item): item is MyInvitation => isRecord(item) && isString(item.id) && isRecord(item.trip),
  )
}

export async function answerInvitation(
  token: string,
  invitationId: string,
  accept: boolean,
): Promise<void> {
  await apiSend(
    'POST',
    `/users/me/invitations/${encodeURIComponent(invitationId)}/${accept ? 'accept' : 'decline'}`,
    {
      token,
    },
  )
}

// ---- Share link ----------------------------------------------------------------------------

export interface ShareStatus {
  active: boolean
  createdAt: string | null
}

export async function fetchShareStatus(
  token: string,
  tripId: string,
  signal?: AbortSignal,
): Promise<ShareStatus> {
  const { data } = await apiGet(`${tripPath(tripId)}/share-link`, { token, signal })
  if (!isRecord(data) || typeof data.active !== 'boolean') throw invalid()
  return { active: data.active, createdAt: isString(data.createdAt) ? data.createdAt : null }
}

/** Creates a new public link; the token is returned only now. */
export async function createShareLink(token: string, tripId: string): Promise<string> {
  const { data } = await apiSend('POST', `${tripPath(tripId)}/share-link`, { token })
  if (!isRecord(data) || !isString(data.token)) throw invalid()
  return data.token
}

export async function revokeShareLink(token: string, tripId: string): Promise<void> {
  await apiSend('DELETE', `${tripPath(tripId)}/share-link`, { token })
}

/** The public page of a share token in this app. */
export function shareUrl(shareToken: string): string {
  return `${window.location.origin}/shared/${shareToken}`
}

// ---- Public (no account) -------------------------------------------------------------------

export async function fetchSharedTrip(
  shareToken: string,
  signal?: AbortSignal,
): Promise<SharedTripPlan> {
  const { data } = await apiGet(`/shared/${encodeURIComponent(shareToken)}`, { signal })
  return toShared(data)
}

export const sharedPhotoPath = (shareToken: string, photoId: string) =>
  `/shared/${encodeURIComponent(shareToken)}/photos/${encodeURIComponent(photoId)}`

export async function downloadSharedPdf(shareToken: string): Promise<Blob> {
  return asPdf(await apiBlob(`/shared/${encodeURIComponent(shareToken)}/pdf`))
}

/** Saves a downloaded file with the browser's normal download. */
export function saveBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  document.body.append(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

/** "Ibadan" → "Triply-Ibadan-Itinerary.pdf" (same rule as the backend's pdfFileName). */
export function pdfName(tripName: string): string {
  const base = tripName
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ı/g, 'i')
    .split(/[^A-Za-z0-9]+/)
    .filter((word) => word !== '')
    .map((word) => word[0].toUpperCase() + word.slice(1))
    .join('-')
    .slice(0, 60)
    .replace(/-+$/, '')
  return `Triply-${base || 'Trip'}-Itinerary.pdf`
}

// ---- Place search and route suggestion -----------------------------------------------------

export interface PlaceResult {
  id: string
  name: string
  address: string | null
  latitude: number
  longitude: number
}

/** GET /places/search (api-contract §7.11). `near` = a destination slug to search around. */
export async function searchPlaces(
  token: string,
  query: string,
  near: string | null,
  signal?: AbortSignal,
): Promise<PlaceResult[]> {
  const params: Record<string, string> = { q: query, limit: '6' }
  if (near !== null) params.near = near
  const { data } = await apiGet('/places/search', { token, signal, params })
  if (!Array.isArray(data)) throw invalid()
  return data.flatMap((item): PlaceResult[] =>
    isRecord(item) &&
    isString(item.id) &&
    isString(item.name) &&
    typeof item.latitude === 'number' &&
    typeof item.longitude === 'number'
      ? [
          {
            id: item.id,
            name: item.name,
            address: isString(item.address) ? item.address : null,
            latitude: item.latitude,
            longitude: item.longitude,
          },
        ]
      : [],
  )
}

export interface RoutePlan {
  /** Trip–city link ids in visiting order. */
  order: string[]
  distanceKm: number
}

export interface RouteSuggestion {
  current: RoutePlan
  suggested: RoutePlan
  savingKm: number
  alreadyBest: boolean
}

function toRoutePlan(value: unknown): RoutePlan {
  if (
    !isRecord(value) ||
    !Array.isArray(value.order) ||
    !value.order.every(isString) ||
    typeof value.distanceKm !== 'number'
  )
    throw invalid()
  return { order: value.order, distanceKm: value.distanceKm }
}

/** GET /trips/:tripId/route-suggestion (api-contract §7.12). */
export async function fetchRouteSuggestion(
  token: string,
  tripId: string,
): Promise<RouteSuggestion> {
  const { data } = await apiGet(`${tripPath(tripId)}/route-suggestion`, { token })
  if (!isRecord(data) || typeof data.savingKm !== 'number') throw invalid()
  const current = toRoutePlan(data.current)
  const suggested = toRoutePlan(data.suggested)
  const ids = new Set(current.order)
  if (
    typeof data.alreadyBest !== 'boolean' ||
    ids.size !== current.order.length ||
    suggested.order.length !== ids.size ||
    !suggested.order.every((id) => ids.delete(id)) ||
    suggested.order[0] !== current.order[0]
  )
    throw invalid()
  return {
    current,
    suggested,
    savingKm: data.savingKm,
    alreadyBest: data.alreadyBest === true,
  }
}
