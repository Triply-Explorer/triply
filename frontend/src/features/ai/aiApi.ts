import { ApiError, apiSend } from '../../lib/api/client.ts'
import { isRecord } from '../../lib/api/guards.ts'

/**
 * Triply AI (backend/docs/api-contract.md §7.14). The model runs on the backend only; these
 * calls never carry a provider key. Generation and chat return previews; nothing is saved
 * until an apply call with the preview's proposal id.
 */

export const INTERESTS = [
  'history',
  'culture',
  'museums',
  'architecture',
  'art',
  'nature',
  'food',
  'shopping',
  'nightlife',
  'entertainment',
  'relaxation',
] as const
export type Interest = (typeof INTERESTS)[number]

export interface AiPreferences {
  budget?: 'low' | 'medium' | 'high'
  pace?: 'relaxed' | 'balanced' | 'packed'
  interests?: Interest[]
  food?: string
  notes?: string
}

/** The preferences as the API takes them: blanks left out. */
export function cleanPreferences(value: AiPreferences): AiPreferences | undefined {
  const food = value.food?.trim()
  const notes = value.notes?.trim()
  const cleaned: AiPreferences = {
    ...(value.pace ? { pace: value.pace } : {}),
    ...(value.budget ? { budget: value.budget } : {}),
    ...(value.interests && value.interests.length > 0 ? { interests: value.interests } : {}),
    ...(food ? { food } : {}),
    ...(notes ? { notes } : {}),
  }
  return Object.keys(cleaned).length === 0 ? undefined : cleaned
}

/** Limits the backend enforces (validators/ai.validators.ts). */
export const MAX_AI_DAYS = 21
export const MAX_AI_CITIES = 8
export const MAX_CHAT_MESSAGES = 20
export const MAX_MESSAGE_LENGTH = 2000
export const MAX_NOTES_LENGTH = 500
export const MAX_FOOD_LENGTH = 200

export interface Leg {
  from: string
  to: string
  /** Great-circle distance: not a road or travel distance. */
  straightLineKm: number
}

export interface AiCity {
  slug: string
  name: string
  countryCode: string
  countryName: string
  latitude: number
  longitude: number
}

export interface CitySuggestions {
  country: { code: string; name: string }
  totalDays: number
  suggestions: { city: AiCity; days: number; reason: string }[]
  legs: Leg[]
  notes: string[]
  skipped: string[]
}

export interface DraftStop {
  ref: string
  name: string
  category: string
  description: string | null
  address: string | null
  latitude: number | null
  longitude: number | null
  startTime: string | null
  aiNote: string
  attribution: string
}

export interface DraftDay {
  dayNumber: number
  date: string
  citySlug: string
  theme: string
  stops: DraftStop[]
  straightLineKm: number | null
  transfer: Leg | null
}

export interface ItineraryPreview {
  proposalId: string
  expiresAt: string
  skipped: string[]
  placesUnavailable: string[]
  draft: {
    name: string
    startDate: string
    endDate: string
    cities: AiCity[]
    legs: Leg[]
    notes: string[]
    days: DraftDay[]
  }
}

/** A complete day-by-day plan for a saved trip; saved with applyTripProposal like a chat proposal. */
export interface TripItinerary {
  proposal: EditProposal
  draft: ItineraryPreview['draft']
  skipped: string[]
  placesUnavailable: string[]
  /** True when the server returned a still-open identical preview instead of asking the AI again. */
  reused: boolean
}

export type ChangeKind = 'add' | 'remove' | 'move' | 'time' | 'reorder' | 'add_days'

export interface ProposalStop {
  id: string | null
  name: string
  startTime: string | null
  latitude: number | null
  longitude: number | null
  isNew: boolean
  moved: boolean
}

export interface EditProposal {
  proposalId: string
  expiresAt: string
  newEndDate: string | null
  requiresConfirmation: boolean
  changes: { kind: ChangeKind; description: string; dayNumber: number | null }[]
  removals: { id: string; name: string; dayNumber: number }[]
  days: {
    dayNumber: number
    date: string
    changed: boolean
    straightLineKm: number | null
    stops: ProposalStop[]
  }[]
}

export interface ChatAnswer {
  reply: string
  impractical: string | null
  skipped: string[]
  readOnly: boolean
  proposal: EditProposal | null
}

export interface ChatMessage {
  role: 'user' | 'assistant'
  content: string
}

// ---- Answer checks: the fields the UI reads, so a changed backend fails loudly. ----

function invalid(): ApiError {
  return new ApiError('invalid-response', 'Triply AI sent an answer in an unexpected format')
}
const str = (value: unknown): string => {
  if (typeof value !== 'string') throw invalid()
  return value
}
const num = (value: unknown): number => {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw invalid()
  return value
}
const optStr = (value: unknown): string | null => (value === null ? null : str(value))
const optNum = (value: unknown): number | null => (value === null ? null : num(value))
const strings = (value: unknown): string[] => (Array.isArray(value) ? value.map(str) : [])
const rec = (value: unknown): Record<string, unknown> => {
  if (!isRecord(value)) throw invalid()
  return value
}
const list = <T>(value: unknown, map: (item: unknown) => T): T[] => {
  if (!Array.isArray(value)) throw invalid()
  return value.map(map)
}

function toLeg(value: unknown): Leg {
  const leg = rec(value)
  return { from: str(leg.from), to: str(leg.to), straightLineKm: num(leg.straightLineKm) }
}

function toCity(value: unknown): AiCity {
  const city = rec(value)
  return {
    slug: str(city.slug),
    name: str(city.name),
    countryCode: str(city.countryCode),
    countryName: str(city.countryName),
    latitude: num(city.latitude),
    longitude: num(city.longitude),
  }
}

function toSuggestions(value: unknown): CitySuggestions {
  const data = rec(value)
  const country = rec(data.country)
  return {
    country: { code: str(country.code), name: str(country.name) },
    totalDays: num(data.totalDays),
    suggestions: list(data.suggestions, (item) => {
      const entry = rec(item)
      return { city: toCity(entry.city), days: num(entry.days), reason: str(entry.reason) }
    }),
    legs: list(data.legs, toLeg),
    notes: strings(data.notes),
    skipped: strings(data.skipped),
  }
}

function toDraftStop(value: unknown): DraftStop {
  const stop = rec(value)
  return {
    ref: str(stop.ref),
    name: str(stop.name),
    category: str(stop.category),
    description: optStr(stop.description),
    address: optStr(stop.address),
    latitude: optNum(stop.latitude),
    longitude: optNum(stop.longitude),
    startTime: optStr(stop.startTime),
    aiNote: str(stop.aiNote),
    attribution: str(stop.attribution),
  }
}

function toDraft(value: unknown): ItineraryPreview['draft'] {
  const draft = rec(value)
  return {
    name: str(draft.name),
    startDate: str(draft.startDate),
    endDate: str(draft.endDate),
    cities: list(draft.cities, toCity),
    legs: list(draft.legs, toLeg),
    notes: strings(draft.notes),
    days: list(draft.days, (item) => {
      const day = rec(item)
      return {
        dayNumber: num(day.dayNumber),
        date: str(day.date),
        citySlug: str(day.citySlug),
        theme: str(day.theme),
        stops: list(day.stops, toDraftStop),
        straightLineKm: optNum(day.straightLineKm),
        transfer: day.transfer === null ? null : toLeg(day.transfer),
      }
    }),
  }
}

function toPreview(value: unknown): ItineraryPreview {
  const data = rec(value)
  return {
    proposalId: str(data.proposalId),
    expiresAt: str(data.expiresAt),
    skipped: strings(data.skipped),
    placesUnavailable: strings(data.placesUnavailable),
    draft: toDraft(data.draft),
  }
}

const CHANGE_KINDS: readonly ChangeKind[] = ['add', 'remove', 'move', 'time', 'reorder', 'add_days']

function toProposal(value: unknown): EditProposal {
  const data = rec(value)
  return {
    proposalId: str(data.proposalId),
    expiresAt: str(data.expiresAt),
    newEndDate: optStr(data.newEndDate),
    requiresConfirmation: data.requiresConfirmation === true,
    changes: list(data.changes, (item) => {
      const change = rec(item)
      const kind = str(change.kind) as ChangeKind
      if (!CHANGE_KINDS.includes(kind)) throw invalid()
      return { kind, description: str(change.description), dayNumber: optNum(change.dayNumber) }
    }),
    removals: list(data.removals, (item) => {
      const removal = rec(item)
      return { id: str(removal.id), name: str(removal.name), dayNumber: num(removal.dayNumber) }
    }),
    days: list(data.days, (item) => {
      const day = rec(item)
      return {
        dayNumber: num(day.dayNumber),
        date: str(day.date),
        changed: day.changed === true,
        straightLineKm: optNum(day.straightLineKm),
        stops: list(day.stops, (entry) => {
          const stop = rec(entry)
          return {
            id: optStr(stop.id),
            name: str(stop.name),
            startTime: optStr(stop.startTime),
            latitude: optNum(stop.latitude),
            longitude: optNum(stop.longitude),
            isNew: stop.isNew === true,
            moved: stop.moved === true,
          }
        }),
      }
    }),
  }
}

export function toTripItinerary(value: unknown): TripItinerary {
  const data = rec(value)
  return {
    proposal: toProposal(data.proposal),
    draft: toDraft(data.draft),
    skipped: strings(data.skipped),
    placesUnavailable: strings(data.placesUnavailable),
    reused: data.reused === true,
  }
}

function toChatAnswer(value: unknown): ChatAnswer {
  const data = rec(value)
  return {
    reply: str(data.reply),
    impractical: optStr(data.impractical),
    skipped: strings(data.skipped),
    readOnly: data.readOnly === true,
    proposal: data.proposal === null ? null : toProposal(data.proposal),
  }
}

// ---- Calls ----

const tripPath = (tripId: string) => `/trips/${encodeURIComponent(tripId)}`

export async function suggestCities(
  token: string,
  body: { countryCode: string; startDate: string; endDate: string; preferences?: AiPreferences },
  signal?: AbortSignal,
): Promise<CitySuggestions> {
  const { data } = await apiSend('POST', '/ai/city-suggestions', { token, body, signal })
  return toSuggestions(data)
}

export async function generateItinerary(
  token: string,
  body: {
    cities: string[]
    startDate: string
    endDate: string
    name?: string
    preferences?: AiPreferences
  },
  signal?: AbortSignal,
): Promise<ItineraryPreview> {
  const { data } = await apiSend('POST', '/ai/itineraries', { token, body, signal })
  return toPreview(data)
}

/** Saves a generated draft as a new trip (owned by the caller); returns the trip's id. */
export async function applyItinerary(
  token: string,
  proposalId: string,
  body: { name?: string; omitStops?: string[] },
): Promise<string> {
  const { data } = await apiSend(
    'POST',
    `/ai/itineraries/${encodeURIComponent(proposalId)}/apply`,
    { token, body },
  )
  return str(rec(data).id)
}

export async function chatAboutTrip(
  token: string,
  tripId: string,
  body: { messages: ChatMessage[]; preferences?: AiPreferences },
  signal?: AbortSignal,
): Promise<ChatAnswer> {
  const { data } = await apiSend('POST', `${tripPath(tripId)}/ai/chat`, { token, body, signal })
  return toChatAnswer(data)
}

/**
 * Asks for a complete itinerary for a saved trip (owner or editor). replace: the plan may replace
 * the trip's stops (otherwise 409 ITINERARY_EXISTS when it has some); previousProposalId: a
 * preview the caller is done with, so a fresh plan is made instead of returning it again.
 */
export async function generateTripItinerary(
  token: string,
  tripId: string,
  body: { preferences?: AiPreferences; replace?: boolean; previousProposalId?: string },
  signal?: AbortSignal,
): Promise<TripItinerary> {
  const { data } = await apiSend('POST', `${tripPath(tripId)}/ai/itinerary`, {
    token,
    body,
    signal,
  })
  return toTripItinerary(data)
}

export async function applyTripProposal(
  token: string,
  tripId: string,
  proposalId: string,
  confirmRemovals: boolean,
): Promise<void> {
  await apiSend(
    'POST',
    `${tripPath(tripId)}/ai/proposals/${encodeURIComponent(proposalId)}/apply`,
    { token, body: { confirmRemovals } },
  )
}

/** A plain message for a failed Triply AI call (never technical details). */
export function describeAiError(error: ApiError): string {
  if (error.kind === 'network') return 'Connection problem: check your internet and try again.'
  switch (error.code) {
    case 'SERVICE_NOT_CONFIGURED':
      return 'Triply AI is not set up on this server yet (the AI provider key is missing).'
    case 'AI_UNAVAILABLE':
      return 'Triply AI is busy or unavailable right now. Please try again in a minute.'
    case 'AI_INVALID_OUTPUT':
      return 'Triply AI could not produce a usable plan this time. Try again or change the request.'
    case 'AI_REFUSED':
      return 'Triply AI cannot help with that request. Try asking it as a travel question.'
    case 'RATE_LIMITED':
      return 'You have asked Triply AI a lot in a short time. Please wait a few minutes.'
    case 'PROPOSAL_EXPIRED':
      return 'This suggestion has expired. Ask again for a fresh one.'
    case 'PROPOSAL_STALE':
      return 'The trip changed since this suggestion was made, so it was not applied. Ask again.'
    case 'CONFIRMATION_REQUIRED':
      return 'This change removes stops. Confirm the removal to apply it.'
    case 'TRIP_HAS_NO_CITIES':
      return 'Add at least one city to this trip first, then Triply AI can plan its days.'
    case 'TRIP_TOO_LONG':
      return `Triply AI plans trips of up to ${MAX_AI_DAYS} days. Shorten the dates to generate a plan.`
    case 'ITINERARY_EXISTS':
      return 'This trip already has stops. Choose Regenerate to replace them with a new plan.'
    case 'COUNTRY_NOT_FOUND':
      return 'That country has no destinations in Triply yet.'
    case 'DESTINATION_NOT_FOUND':
      return 'One of the chosen cities is no longer available.'
    // Triply AI reads the catalog and the trip from the database on every request, so a lost
    // database connection fails it too; nothing was changed or saved.
    case 'DATABASE_UNAVAILABLE':
      return 'Triply cannot reach its database right now, so nothing was changed. Please try again in a moment.'
    case 'UPSTREAM_ERROR':
      return 'A service Triply AI relies on did not respond, so nothing was changed. Please try again in a moment.'
    default:
      break
  }
  if (error.kind === 'invalid-response') return 'Triply AI sent an answer we could not read.'
  if (error.status === 400) return 'Please check the trip details and try again.'
  if (error.status === 403) return 'Only the trip owner and editors can apply changes.'
  if (error.status === 404) return 'This trip no longer exists or is not shared with you.'
  if (error.status === 429) return 'Too many requests. Please wait a few minutes.'
  return 'Something went wrong with Triply AI. Please try again in a moment.'
}
