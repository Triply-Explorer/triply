import { z } from 'zod';

/** The longest note, in Unicode code points (as PostgreSQL's char_length counts them). */
export const MAX_POSTCARD_NOTE = 280;

/** Characters as a person counts them: an emoji is one, not two UTF-16 units. */
export const noteLength = (value: string): number => [...value].length;

/**
 * PUT /users/me/postcards/:countryCode body: the note, kept as written (line breaks too).
 * It must contain something other than spaces and be at most 280 characters.
 */
export const postcardBodySchema = z.strictObject({
  note: z
    .string({ error: 'Must be a text of 1 to 280 characters' })
    .refine((value) => value.trim().length > 0, 'Must not be empty')
    .refine((value) => noteLength(value) <= MAX_POSTCARD_NOTE, `Must be at most ${MAX_POSTCARD_NOTE} characters`),
});
export type PostcardBody = z.output<typeof postcardBodySchema>;
