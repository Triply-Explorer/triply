/**
 * Validation for the Triply AI endpoints. Every preference is optional: a first itinerary can be
 * generated from destinations and dates alone. Bodies are strict objects (unknown fields → 400).
 */
import { z } from 'zod';
import { isUuid, cityIdSchema } from './trip.validators.js';
import { isCalendarDate } from './trip.validators.js';

/** Longest trip Triply AI plans day by day in one request. */
export const MAX_AI_DAYS = 21;
/** Most destinations in one generated itinerary. */
export const MAX_AI_CITIES = 8;
export const MAX_CHAT_MESSAGES = 20;
export const MAX_CHAT_MESSAGE_LENGTH = 2_000;

const CONTROL_CHARACTERS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;

const freeText = (max: number) =>
  z
    .string({ error: `Must be text of at most ${max} characters` })
    .trim()
    .max(max, `Must be at most ${max} characters`)
    .refine((value) => !CONTROL_CHARACTERS.test(value), 'Must not contain control characters');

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
] as const;

export const preferencesSchema = z.strictObject({
  budget: z.enum(['low', 'medium', 'high']).optional(),
  pace: z.enum(['relaxed', 'balanced', 'packed']).optional(),
  interests: z.array(z.enum(INTERESTS)).max(INTERESTS.length).optional(),
  /** Diet or taste, e.g. "vegetarian, loves street food". */
  food: freeText(200).optional(),
  /** Anything else the traveller wants the planner to know. */
  notes: freeText(500).optional(),
});
export type Preferences = z.output<typeof preferencesSchema>;

const dateSchema = z
  .string({ error: 'Must be a date in YYYY-MM-DD format' })
  .refine(isCalendarDate, 'Must be a real date in YYYY-MM-DD format');

const DAY_MS = 86_400_000;
const dayCount = (start: string, end: string) =>
  Math.round((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / DAY_MS) + 1;

const datesRefinement = <T extends { startDate: string; endDate: string }>(schema: z.ZodType<T>) =>
  schema
    .refine((body) => body.endDate >= body.startDate, { path: ['endDate'], error: 'Must be on or after startDate' })
    .refine((body) => dayCount(body.startDate, body.endDate) <= MAX_AI_DAYS, {
      path: ['endDate'],
      error: `Triply AI plans trips of up to ${MAX_AI_DAYS} days`,
    });

/** POST /ai/city-suggestions: only a country was chosen. */
export const citySuggestionsBodySchema = datesRefinement(
  z.strictObject({
    countryCode: z
      .string({ error: 'Must be a two-letter country code' })
      .regex(/^[A-Za-z]{2}$/, 'Must be a two-letter country code')
      .transform((code) => code.toUpperCase()),
    startDate: dateSchema,
    endDate: dateSchema,
    preferences: preferencesSchema.optional(),
  }),
);
export type CitySuggestionsBody = z.output<typeof citySuggestionsBodySchema>;

/** POST /ai/itineraries: one or more destinations, in the traveller's preferred order. */
export const generateItineraryBodySchema = datesRefinement(
  z.strictObject({
    cities: z
      .array(cityIdSchema, { error: 'Must be a list of destination ids' })
      .min(1, 'Choose at least one destination')
      .max(MAX_AI_CITIES, `At most ${MAX_AI_CITIES} destinations`)
      .refine((ids) => new Set(ids).size === ids.length, 'Must not contain the same destination twice'),
    startDate: dateSchema,
    endDate: dateSchema,
    name: freeText(120).optional(),
    preferences: preferencesSchema.optional(),
  }),
);
export type GenerateItineraryBody = z.output<typeof generateItineraryBodySchema>;

/** POST /ai/itineraries/:proposalId/apply: optionally leave out some suggested stops. */
export const applyItineraryBodySchema = z
  .strictObject({
    name: freeText(120).min(1, 'Must not be blank').optional(),
    omitStops: z.array(z.string().regex(/^[PF]\d{1,4}$/, 'Must be a suggested stop reference')).max(500).optional(),
  })
  .optional()
  .transform((body) => body ?? {});
export type ApplyItineraryBody = z.output<typeof applyItineraryBodySchema>;

const chatMessageSchema = z.strictObject({
  role: z.enum(['user', 'assistant']),
  content: freeText(MAX_CHAT_MESSAGE_LENGTH).min(1, 'Must not be blank'),
});

/** POST /trips/:tripId/ai/chat: the conversation so far (kept by the client), last turn the user's. */
export const chatBodySchema = z.strictObject({
  messages: z
    .array(chatMessageSchema)
    .min(1, 'Send at least one message')
    .max(MAX_CHAT_MESSAGES, `At most ${MAX_CHAT_MESSAGES} messages`)
    .refine((messages) => messages[0]!.role === 'user', 'The first message must be the user’s')
    .refine((messages) => messages.at(-1)!.role === 'user', 'The last message must be the user’s'),
  preferences: preferencesSchema.optional(),
});
export type ChatBody = z.output<typeof chatBodySchema>;

/**
 * POST /trips/:tripId/ai/itinerary: a complete day-by-day plan for a saved trip, as a proposal.
 * `replace` is required when the trip already has stops (they would be replaced; applying asks
 * for confirmRemovals as well). `previousProposalId` names the preview being regenerated, so it
 * is discarded and a fresh plan is made instead of answering the same one again.
 */
export const tripItineraryBodySchema = z
  .strictObject({
    preferences: preferencesSchema.optional(),
    replace: z.boolean().optional(),
    previousProposalId: z
      .string({ error: 'Must be a proposal id (UUID)' })
      .refine(isUuid, 'Must be a proposal id (UUID)')
      .optional(),
  })
  .optional()
  .transform((body) => body ?? {});
export type TripItineraryBody = z.output<typeof tripItineraryBodySchema>;

/** POST /trips/:tripId/ai/proposals/:proposalId/apply */
export const applyEditBodySchema = z
  .strictObject({ confirmRemovals: z.boolean().optional() })
  .optional()
  .transform((body) => body ?? {});

const uuid = (message: string) => z.string({ error: message }).refine(isUuid, message);
export const proposalParamsSchema = z.object({ proposalId: uuid('Must be a proposal id (UUID)') });
export const tripProposalParamsSchema = z.object({
  tripId: uuid('Must be a trip id (UUID)'),
  proposalId: uuid('Must be a proposal id (UUID)'),
});
