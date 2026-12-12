/**
 * Body validation for authentication and profile endpoints. Unknown fields are rejected
 * (strict objects). Messages are fixed strings: passwords and other input are never echoed.
 */
import { z } from 'zod';
import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH } from '../auth/password.js';

const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/;
const SUPPORTED_CURRENCIES: ReadonlySet<string> = new Set(Intl.supportedValuesOf('currency'));

export const emailSchema = z
  .string({ error: 'Must be an e-mail address' })
  .trim()
  .toLowerCase()
  .max(254, 'Must be at most 254 characters')
  .pipe(z.email({ error: 'Must be an e-mail address' }));

const passwordSchema = z
  .string({ error: `Must be ${MIN_PASSWORD_LENGTH}-${MAX_PASSWORD_LENGTH} characters` })
  .min(MIN_PASSWORD_LENGTH, `Must be at least ${MIN_PASSWORD_LENGTH} characters`)
  .max(MAX_PASSWORD_LENGTH, `Must be at most ${MAX_PASSWORD_LENGTH} characters`)
  .refine((value) => value.trim().length > 0, 'Must not be blank');

/** Login accepts any stored password length but still bounds the hashing work. */
const anyPassword = z
  .string({ error: 'Password is required' })
  .min(1, 'Password is required')
  .max(MAX_PASSWORD_LENGTH, `Must be at most ${MAX_PASSWORD_LENGTH} characters`);

const displayNameSchema = z
  .string({ error: 'Must be 1-50 characters' })
  .trim()
  .min(1, 'Must not be blank')
  .max(50, 'Must be at most 50 characters')
  .refine((value) => !CONTROL_CHARACTERS.test(value), 'Must not contain control characters');

export const registerBodySchema = z.strictObject({
  email: emailSchema,
  password: passwordSchema,
  displayName: displayNameSchema,
});

export const loginBodySchema = z.strictObject({
  email: emailSchema,
  password: anyPassword,
});

/** Empty strings clear optional text fields. */
const nullableText = (max: number) =>
  z
    .string({ error: `Must be text of at most ${max} characters or null` })
    .trim()
    .max(max, `Must be at most ${max} characters`)
    .transform((value) => (value === '' ? null : value))
    .nullable();

export const updateProfileBodySchema = z
  .strictObject({
    displayName: displayNameSchema.optional(),
    avatarUrl: z
      .string({ error: 'Must be an https URL or null' })
      .trim()
      .max(2048, 'Must be at most 2048 characters')
      .transform((value) => (value === '' ? null : value))
      .pipe(z.url({ protocol: /^https$/, error: 'Must be an https URL or null' }).nullable())
      .nullable()
      .optional(),
    bio: nullableText(500).optional(),
    homeCountryCode: z
      .string({ error: 'Must be a two-letter ISO country code or null' })
      .regex(/^[A-Za-z]{2}$/, 'Must be a two-letter ISO country code or null')
      .transform((value) => value.toUpperCase())
      .nullable()
      .optional(),
    preferredCurrency: z
      .string({ error: 'Must be an ISO 4217 currency code or null' })
      .regex(/^[A-Za-z]{3}$/, 'Must be an ISO 4217 currency code or null')
      .transform((value) => value.toUpperCase())
      .refine((value) => SUPPORTED_CURRENCIES.has(value), 'Must be an ISO 4217 currency code or null')
      .nullable()
      .optional(),
  })
  .refine((body) => Object.values(body).some((value) => value !== undefined), 'At least one field is required');
export type UpdateProfileBody = z.output<typeof updateProfileBodySchema>;

export const changePasswordBodySchema = z
  .strictObject({ currentPassword: anyPassword, newPassword: passwordSchema })
  .refine((body) => body.currentPassword !== body.newPassword, {
    path: ['newPassword'],
    error: 'Must differ from the current password',
  });
