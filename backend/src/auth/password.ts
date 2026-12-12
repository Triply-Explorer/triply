import argon2 from 'argon2';

/**
 * Argon2id with the OWASP Password Storage Cheat Sheet baseline (19 MiB, 2 iterations,
 * 1 lane). The PHC string stores salt and parameters, so they can be raised later.
 */
const ARGON2_OPTIONS = { type: argon2.argon2id, memoryCost: 19_456, timeCost: 2, parallelism: 1 } as const;

export const MIN_PASSWORD_LENGTH = 8;
/** Upper bound keeps hashing cost bounded (Argon2 accepts any length). */
export const MAX_PASSWORD_LENGTH = 128;

export function hashPassword(password: string): Promise<string> {
  return argon2.hash(password, ARGON2_OPTIONS);
}

export async function verifyPassword(hash: string, password: string): Promise<boolean> {
  try {
    return await argon2.verify(hash, password);
  } catch {
    // Malformed hash: never a match, never a crash.
    return false;
  }
}

let dummyHash: Promise<string> | undefined;

/**
 * Burns the same time as a real verification when the e-mail is unknown, so login
 * response times do not reveal which e-mails are registered.
 */
export async function verifyAgainstDummy(password: string): Promise<false> {
  dummyHash ??= hashPassword('triply-dummy-password-for-timing');
  await verifyPassword(await dummyHash, password);
  return false;
}
