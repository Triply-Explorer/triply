/**
 * Validation for the itinerary endpoints (api-contract §7.6). Bodies are strict objects:
 * unknown fields → 400 VALIDATION_ERROR. Optional text fields are trimmed; an empty string
 * (or null on update) clears them.
 */
import { z } from 'zod';
import { isUuid } from './trip.validators.js';

export const MAX_STOP_NAME_LENGTH = 120;
export const MAX_STOP_NOTE_LENGTH = 2000;
export const MAX_STOP_ADDRESS_LENGTH = 300;
export const MAX_REORDER_ITEMS = 200;

const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/;
/** Control characters except tab and line breaks, which a note may contain. */
const NOTE_CONTROL_CHARACTERS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;

const nameSchema = z
  .string({ error: `Must be 1-${MAX_STOP_NAME_LENGTH} characters` })
  .trim()
  .min(1, 'Must not be blank')
  .max(MAX_STOP_NAME_LENGTH, `Must be at most ${MAX_STOP_NAME_LENGTH} characters`)
  .refine((value) => !CONTROL_CHARACTERS.test(value), 'Must not contain control characters');

/** Trimmed text or null; '' becomes null. */
const optionalText = (max: number, controls: RegExp) =>
  z
    .string({ error: `Must be text of at most ${max} characters or null` })
    .trim()
    .max(max, `Must be at most ${max} characters`)
    .refine((value) => !controls.test(value), 'Must not contain control characters')
    .transform((value) => (value === '' ? null : value))
    .nullable();

const noteSchema = optionalText(MAX_STOP_NOTE_LENGTH, NOTE_CONTROL_CHARACTERS);
const addressSchema = optionalText(MAX_STOP_ADDRESS_LENGTH, CONTROL_CHARACTERS);

const startTimeSchema = z
  .string({ error: 'Must be a time in HH:MM format or null' })
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Must be a time in HH:MM format (00:00-23:59)')
  .nullable();

export const dayNumberSchema = z
  .number({ error: 'Must be a day number' })
  .int('Must be a whole number')
  .min(1, 'Must be at least 1')
  .max(366, 'Must be at most 366');

const latitudeSchema = z.number({ error: 'Must be a number or null' }).min(-90).max(90).nullable();
const longitudeSchema = z.number({ error: 'Must be a number or null' }).min(-180).max(180).nullable();

const uuidSchema = (message: string) => z.string({ error: message }).refine(isUuid, message);
const destinationIdSchema = uuidSchema('Must be a trip destination id (UUID) or null').nullable();

const coordinatesTogether = (body: { latitude?: number | null; longitude?: number | null }) =>
  (body.latitude === undefined) === (body.longitude === undefined) &&
  (body.latitude === null) === (body.longitude === null);
const COORDINATES_ERROR = { path: ['longitude'], error: 'Send latitude and longitude together' };

export const createStopBodySchema = z
  .strictObject({
    dayNumber: dayNumberSchema,
    name: nameSchema,
    note: noteSchema.optional(),
    startTime: startTimeSchema.optional(),
    address: addressSchema.optional(),
    latitude: latitudeSchema.optional(),
    longitude: longitudeSchema.optional(),
    destinationId: destinationIdSchema.optional(),
  })
  .refine(coordinatesTogether, COORDINATES_ERROR);
export type CreateStopBody = z.output<typeof createStopBodySchema>;

export const updateStopBodySchema = z
  .strictObject({
    dayNumber: dayNumberSchema.optional(),
    name: nameSchema.optional(),
    note: noteSchema.optional(),
    startTime: startTimeSchema.optional(),
    address: addressSchema.optional(),
    latitude: latitudeSchema.optional(),
    longitude: longitudeSchema.optional(),
    destinationId: destinationIdSchema.optional(),
  })
  .refine((body) => Object.values(body).some((value) => value !== undefined), 'At least one field is required')
  .refine(
    (body) => body.latitude === undefined || body.longitude === undefined || (body.latitude === null) === (body.longitude === null),
    COORDINATES_ERROR,
  );
export type UpdateStopBody = z.output<typeof updateStopBodySchema>;

const idList = (field: string, message: string) =>
  z
    .array(uuidSchema(message), { error: `Must be a list of ids` })
    .max(MAX_REORDER_ITEMS, `At most ${MAX_REORDER_ITEMS} items`)
    .refine((ids) => new Set(ids.map((id) => id.toLowerCase())).size === ids.length, `${field} must not repeat an id`);

export const reorderStopsBodySchema = z.strictObject({ stopIds: idList('stopIds', 'Must be a stop id (UUID)') });
export const reorderDestinationsBodySchema = z.strictObject({
  destinationIds: idList('destinationIds', 'Must be a trip destination id (UUID)'),
});

export const stopParamsSchema = z.object({
  tripId: uuidSchema('Must be a trip id (UUID)'),
  stopId: uuidSchema('Must be a stop id (UUID)'),
});
export const dayParamsSchema = z.object({
  tripId: uuidSchema('Must be a trip id (UUID)'),
  dayNumber: z
    .string()
    .regex(/^\d{1,3}$/, 'Must be a day number')
    .transform(Number)
    .pipe(dayNumberSchema),
});
export const photoParamsSchema = z.object({
  tripId: uuidSchema('Must be a trip id (UUID)'),
  stopId: uuidSchema('Must be a stop id (UUID)'),
  photoId: uuidSchema('Must be a photo id (UUID)'),
});
