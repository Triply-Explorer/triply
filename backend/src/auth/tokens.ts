import { createHash, randomBytes } from 'node:crypto';
import { SignJWT, errors, jwtVerify } from 'jose';
import { env } from '../config/env.js';
import { AppError } from '../utils/AppError.js';

const ISSUER = 'triply-api';
const AUDIENCE = 'triply-web';
const ALGORITHM = 'HS256';
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** 256-bit refresh tokens, base64url: 43 characters. */
const REFRESH_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export interface AccessTokenClaims {
  userId: string;
  tokenVersion: number;
}

export function accessTokenTtlSeconds(): number {
  return env.ACCESS_TOKEN_TTL_MINUTES * 60;
}

export function refreshTokenTtlMs(): number {
  return env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000;
}

function secretKey(): Uint8Array {
  if (!env.JWT_ACCESS_SECRET) {
    throw new AppError('Authentication is not configured on this server', 503, 'SERVICE_NOT_CONFIGURED');
  }
  return new TextEncoder().encode(env.JWT_ACCESS_SECRET);
}

/** Fails fast (503) before any database work when JWT_ACCESS_SECRET is missing. */
export function assertAuthConfigured(): void {
  secretKey();
}

export function signAccessToken(claims: AccessTokenClaims): Promise<string> {
  return new SignJWT({ ver: claims.tokenVersion })
    .setProtectedHeader({ alg: ALGORITHM, typ: 'JWT' })
    .setSubject(claims.userId)
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(`${accessTokenTtlSeconds()}s`)
    .sign(secretKey());
}

const unauthenticated = (message: string) => new AppError(message, 401, 'UNAUTHENTICATED');

/** Verifies signature, algorithm, issuer, audience and expiry. Any failure → 401 UNAUTHENTICATED. */
export async function verifyAccessToken(token: string): Promise<AccessTokenClaims> {
  const key = secretKey();
  try {
    const { payload } = await jwtVerify(token, key, {
      algorithms: [ALGORITHM],
      issuer: ISSUER,
      audience: AUDIENCE,
      requiredClaims: ['exp', 'iat', 'sub'],
    });
    const { sub, ver } = payload;
    if (typeof sub !== 'string' || !UUID_PATTERN.test(sub) || typeof ver !== 'number' || !Number.isSafeInteger(ver) || ver < 0) {
      throw unauthenticated('Invalid access token');
    }
    return { userId: sub, tokenVersion: ver };
  } catch (error) {
    if (error instanceof AppError) throw error;
    if (error instanceof errors.JWTExpired) throw unauthenticated('Access token expired');
    throw unauthenticated('Invalid access token');
  }
}

export function createRefreshToken(): { token: string; hash: string } {
  const token = randomBytes(32).toString('base64url');
  return { token, hash: hashRefreshToken(token) };
}

/** SHA-256 is enough here: the token is 256 random bits, not a guessable password. */
export function hashRefreshToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

export function isWellFormedRefreshToken(value: unknown): value is string {
  return typeof value === 'string' && REFRESH_TOKEN_PATTERN.test(value);
}
