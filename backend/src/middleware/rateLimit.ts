import type { RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import { env } from '../config/env.js';
import { AppError } from '../utils/AppError.js';

const FIFTEEN_MINUTES_MS = 15 * 60 * 1000;

/**
 * Per-IP limiter (in-memory store: one API process). Answers 429 RATE_LIMITED through the
 * normal error handler and sends the draft-8 RateLimit headers.
 */
export function createRateLimiter(limit: number, windowMs = FIFTEEN_MINUTES_MS): RequestHandler {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, _res, next) => next(new AppError('Too many requests, try again later', 429, 'RATE_LIMITED')),
  });
}

/** Register and login: credential guessing. */
export const credentialsRateLimit = createRateLimiter(env.AUTH_RATE_LIMIT_MAX);
/** Refresh and logout: frequent by design, still bounded. */
export const sessionRateLimit = createRateLimiter(env.AUTH_RATE_LIMIT_MAX * 6);
/** Password change: requires the current password, so also a guessing target. */
export const passwordRateLimit = createRateLimiter(env.AUTH_RATE_LIMIT_MAX);
/** Invitation preview and accept: the token is a guessing target (on top of its 256 bits). */
export const invitationTokenRateLimit = createRateLimiter(env.INVITE_RATE_LIMIT_MAX);
/** Creating invitations: bounds link spraying from one address. */
export const invitationCreateRateLimit = createRateLimiter(env.INVITE_RATE_LIMIT_MAX);
