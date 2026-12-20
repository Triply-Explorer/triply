/**
 * Validation for shared trips (api-contract §7.6). Strict objects, fixed messages: a token
 * or any other input is never echoed back.
 */
import { z } from 'zod';
import { isUuid } from './trip.validators.js';

export const DEFAULT_INVITATION_DAYS = 7;
export const MAX_INVITATION_DAYS = 30;

/** 32 random bytes in base64url without padding (see auth/tokens.ts). */
const INVITATION_TOKEN = /^[A-Za-z0-9_-]{43}$/;

export const createInvitationBodySchema = z.strictObject({
  role: z.enum(['editor', 'viewer'], { error: 'Must be editor or viewer' }),
  expiresInDays: z
    .int({ error: `Must be a whole number of days, 1-${MAX_INVITATION_DAYS}` })
    .min(1, `Must be a whole number of days, 1-${MAX_INVITATION_DAYS}`)
    .max(MAX_INVITATION_DAYS, `Must be a whole number of days, 1-${MAX_INVITATION_DAYS}`)
    .optional()
    .transform((days) => days ?? DEFAULT_INVITATION_DAYS),
});
export type CreateInvitationBody = z.output<typeof createInvitationBodySchema>;

/** The token travels in the body, never in the URL, so it does not reach access logs. */
export const invitationTokenBodySchema = z.strictObject({
  token: z.string({ error: 'Must be an invitation token' }).regex(INVITATION_TOKEN, 'Must be an invitation token'),
});

const uuidParam = (message: string) => z.string({ error: message }).refine(isUuid, message);
const tripId = uuidParam('Must be a trip id (UUID)');

export const invitationParamsSchema = z.object({ tripId, invitationId: uuidParam('Must be an invitation id (UUID)') });
export const memberParamsSchema = z.object({ tripId, userId: uuidParam('Must be a user id (UUID)') });
