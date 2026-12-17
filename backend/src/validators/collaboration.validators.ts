/** Validation for members, invitations, share links and account deletion (api-contract §7.8, §7.9). */
import { z } from 'zod';
import { MAX_PASSWORD_LENGTH } from '../auth/password.js';
import { emailSchema } from './auth.validators.js';
import { isUuid } from './trip.validators.js';

const uuidSchema = (message: string) => z.string({ error: message }).refine(isUuid, message);

export const memberRoleSchema = z.enum(['EDITOR', 'VIEWER'], { error: 'Must be EDITOR or VIEWER' });

export const inviteBodySchema = z.strictObject({ email: emailSchema, role: memberRoleSchema });
export type InviteBody = z.output<typeof inviteBodySchema>;

export const memberRoleBodySchema = z.strictObject({ role: memberRoleSchema });

export const memberParamsSchema = z.object({
  tripId: uuidSchema('Must be a trip id (UUID)'),
  userId: uuidSchema('Must be a user id (UUID)'),
});
export const tripInvitationParamsSchema = z.object({
  tripId: uuidSchema('Must be a trip id (UUID)'),
  invitationId: uuidSchema('Must be an invitation id (UUID)'),
});
export const invitationParamsSchema = z.object({ invitationId: uuidSchema('Must be an invitation id (UUID)') });

/** 32 random bytes in base64url: 43 characters. Anything else cannot be a share token. */
export const SHARE_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
export const sharedPhotoParamsSchema = z.object({ photoId: uuidSchema('Must be a photo id (UUID)') });

/** DELETE /users/me: the current password confirms the deletion. */
export const deleteAccountBodySchema = z.strictObject({
  password: z
    .string({ error: 'Password is required' })
    .min(1, 'Password is required')
    .max(MAX_PASSWORD_LENGTH, `Must be at most ${MAX_PASSWORD_LENGTH} characters`),
});
