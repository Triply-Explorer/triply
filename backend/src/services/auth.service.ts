/**
 * Accounts and sessions (api-contract §7, database-architecture §4.1).
 *
 * - Passwords: Argon2id. Unknown e-mails cost the same time as wrong passwords.
 * - Access tokens: short-lived HS256 JWTs carrying users.token_version.
 * - Refresh tokens: 256-bit random values; only their SHA-256 is stored. Every refresh
 *   revokes the presented token and issues a new one in the same family. Presenting an
 *   already rotated token is treated as theft: the whole family is revoked.
 */
import { randomUUID } from 'node:crypto';
import { hashPassword, verifyAgainstDummy, verifyPassword } from '../auth/password.js';
import {
  accessTokenTtlSeconds,
  assertAuthConfigured,
  createRefreshToken,
  hashRefreshToken,
  isWellFormedRefreshToken,
  refreshTokenTtlMs,
  signAccessToken,
} from '../auth/tokens.js';
import { prisma } from '../config/database.js';
import { Prisma } from '../generated/prisma/client.js';
import type { AuthSession } from '../types/auth.js';
import { AppError } from '../utils/AppError.js';
import { PROFILE_SELECT, toUserProfile } from './user.service.js';

type Db = Prisma.TransactionClient | typeof prisma;

export interface IssuedSession {
  session: AuthSession;
  /** Raw refresh token: only for the Set-Cookie header, never for a response body or log. */
  refreshToken: string;
}

const invalidRefresh = () => new AppError('Session expired, please sign in again', 401, 'UNAUTHENTICATED');

async function insertRefreshToken(db: Db, userId: string, familyId: string): Promise<{ id: string; token: string }> {
  const { token, hash } = createRefreshToken();
  const expiresAt = new Date(Date.now() + refreshTokenTtlMs());
  const rows = await db.$queryRaw<{ id: string }[]>`
    INSERT INTO refresh_tokens (user_id, family_id, token_hash, expires_at)
    VALUES (${userId}::uuid, ${familyId}::uuid, ${hash}, ${expiresAt})
    RETURNING id`;
  return { id: rows[0]!.id, token };
}

async function buildSession(db: Db, userId: string, refreshToken: string): Promise<IssuedSession> {
  const user = await db.user.findUniqueOrThrow({ where: { id: userId }, select: { ...PROFILE_SELECT, tokenVersion: true } });
  const { tokenVersion, ...profile } = user;
  const accessToken = await signAccessToken({ userId, tokenVersion });
  return {
    session: { accessToken, tokenType: 'Bearer', expiresIn: accessTokenTtlSeconds(), user: toUserProfile(profile) },
    refreshToken,
  };
}

export async function register(email: string, password: string, displayName: string): Promise<IssuedSession> {
  assertAuthConfigured();
  const passwordHash = await hashPassword(password);
  return prisma.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<{ id: string }[]>`
      INSERT INTO users (email, password_hash, display_name)
      VALUES (${email}, ${passwordHash}, ${displayName})
      ON CONFLICT (email) DO NOTHING
      RETURNING id`;
    const userId = rows[0]?.id;
    if (userId === undefined) {
      throw new AppError('An account with this e-mail already exists', 409, 'EMAIL_ALREADY_REGISTERED');
    }
    const { token } = await insertRefreshToken(tx, userId, randomUUID());
    return buildSession(tx, userId, token);
  });
}

export async function login(email: string, password: string): Promise<IssuedSession> {
  assertAuthConfigured();
  const user = await prisma.user.findUnique({ where: { email }, select: { id: true, passwordHash: true } });
  const valid = user ? await verifyPassword(user.passwordHash, password) : await verifyAgainstDummy(password);
  if (!user || !valid) {
    throw new AppError('Invalid e-mail or password', 401, 'INVALID_CREDENTIALS');
  }
  return prisma.$transaction(async (tx) => {
    const { token } = await insertRefreshToken(tx, user.id, randomUUID());
    return buildSession(tx, user.id, token);
  });
}

type RotationResult = { kind: 'rotated'; issued: IssuedSession } | { kind: 'reused' } | { kind: 'invalid' };

export async function refresh(presented: string | undefined): Promise<IssuedSession> {
  assertAuthConfigured();
  if (!isWellFormedRefreshToken(presented)) throw invalidRefresh();
  const hash = hashRefreshToken(presented);

  const result = await prisma.$transaction(async (tx): Promise<RotationResult> => {
    // Atomic claim: of two concurrent requests with the same token, only one wins.
    const claimed = await tx.$queryRaw<{ id: string; user_id: string; family_id: string }[]>`
      UPDATE refresh_tokens SET revoked_at = now()
      WHERE token_hash = ${hash} AND revoked_at IS NULL AND expires_at > now()
      RETURNING id, user_id, family_id`;
    const current = claimed[0];
    if (current === undefined) {
      const known = await tx.$queryRaw<{ family_id: string; replaced_by_id: string | null }[]>`
        SELECT family_id, replaced_by_id FROM refresh_tokens WHERE token_hash = ${hash}`;
      const rotated = known[0];
      if (rotated && rotated.replaced_by_id !== null) {
        await tx.$executeRaw`
          UPDATE refresh_tokens SET revoked_at = now()
          WHERE family_id = ${rotated.family_id}::uuid AND revoked_at IS NULL`;
        return { kind: 'reused' };
      }
      return { kind: 'invalid' };
    }
    const next = await insertRefreshToken(tx, current.user_id, current.family_id);
    await tx.$executeRaw`UPDATE refresh_tokens SET replaced_by_id = ${next.id}::uuid WHERE id = ${current.id}::uuid`;
    return { kind: 'rotated', issued: await buildSession(tx, current.user_id, next.token) };
  });

  if (result.kind === 'reused') {
    // No token, user id or IP in the log: the event alone is the signal.
    console.warn('Refresh token reuse detected: token family revoked');
  }
  if (result.kind !== 'rotated') throw invalidRefresh();
  return result.issued;
}

/** Ends the session of the presented cookie. Idempotent: unknown or missing tokens are ignored. */
export async function logout(presented: string | undefined): Promise<void> {
  if (!isWellFormedRefreshToken(presented)) return;
  await prisma.$executeRaw`
    UPDATE refresh_tokens SET revoked_at = now()
    WHERE family_id = (SELECT family_id FROM refresh_tokens WHERE token_hash = ${hashRefreshToken(presented)})
      AND revoked_at IS NULL`;
}

/** Ends every session of the user: refresh tokens revoked, access tokens invalidated via token_version. */
async function revokeAllSessions(db: Db, userId: string): Promise<void> {
  await db.$executeRaw`UPDATE users SET token_version = token_version + 1 WHERE id = ${userId}::uuid`;
  await db.$executeRaw`UPDATE refresh_tokens SET revoked_at = now() WHERE user_id = ${userId}::uuid AND revoked_at IS NULL`;
}

export async function logoutAll(userId: string): Promise<void> {
  await prisma.$transaction((tx) => revokeAllSessions(tx, userId));
}

export async function changePassword(userId: string, currentPassword: string, newPassword: string): Promise<void> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { passwordHash: true } });
  if (user === null) throw new AppError('Session is no longer valid', 401, 'UNAUTHENTICATED');
  if (!(await verifyPassword(user.passwordHash, currentPassword))) {
    throw new AppError('Invalid request body', 400, 'VALIDATION_ERROR', [
      { field: 'currentPassword', message: 'Current password is incorrect' },
    ]);
  }
  const passwordHash = await hashPassword(newPassword);
  await prisma.$transaction(async (tx) => {
    await tx.user.update({ where: { id: userId }, data: { passwordHash, passwordChangedAt: new Date() } });
    await revokeAllSessions(tx, userId);
  });
}

/**
 * Deletes the account after checking the password (DELETE /users/me). Everything personal goes
 * with it (ON DELETE CASCADE): sessions, favorites, passport, the user's own trips with their
 * itineraries, photos, members and share links, and their memberships in other trips. Photos
 * they added to other people's trips stay, without an uploader. Invitations still waiting for
 * this e-mail are declined, so a new account with the same e-mail does not inherit them.
 */
export async function deleteAccount(userId: string, password: string): Promise<void> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { passwordHash: true, email: true } });
  if (user === null) throw new AppError('Session is no longer valid', 401, 'UNAUTHENTICATED');
  if (!(await verifyPassword(user.passwordHash, password))) {
    throw new AppError('Invalid request body', 400, 'VALIDATION_ERROR', [{ field: 'password', message: 'Password is incorrect' }]);
  }
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`
      UPDATE trip_invitations SET status = 'DECLINED', responded_at = now()
      WHERE email = ${user.email} AND status = 'PENDING'`;
    await tx.$executeRaw`DELETE FROM users WHERE id = ${userId}::uuid`;
  });
}
