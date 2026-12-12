import type { NextFunction, Request, Response } from 'express';
import { verifyAccessToken } from '../auth/tokens.js';
import { prisma } from '../config/database.js';
import { AppError } from '../utils/AppError.js';

export interface AuthContext {
  userId: string;
}

const BEARER = /^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/;

/**
 * Requires `Authorization: Bearer <access token>`. Besides the JWT checks, the user must
 * still exist and the token's version must match users.token_version, so a password change
 * or logout-all ends every access token at once. Personal responses are never cached.
 */
export async function requireAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  res.set('Cache-Control', 'no-store');
  const match = BEARER.exec(req.get('authorization') ?? '');
  if (!match) {
    throw new AppError('Authentication required', 401, 'UNAUTHENTICATED');
  }
  const claims = await verifyAccessToken(match[1]!);
  const user = await prisma.user.findUnique({ where: { id: claims.userId }, select: { tokenVersion: true } });
  if (user === null || user.tokenVersion !== claims.tokenVersion) {
    throw new AppError('Session is no longer valid', 401, 'UNAUTHENTICATED');
  }
  res.locals['auth'] = { userId: claims.userId } satisfies AuthContext;
  next();
}

/** The authenticated user of a request that passed requireAuth. */
export function authOf(res: Response): AuthContext {
  const auth = res.locals['auth'] as AuthContext | undefined;
  if (auth === undefined) {
    throw new AppError('Authentication required', 401, 'UNAUTHENTICATED');
  }
  return auth;
}
