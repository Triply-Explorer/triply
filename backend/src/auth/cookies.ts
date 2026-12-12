import type { CookieOptions, Request, Response } from 'express';
import { env, isProduction } from '../config/env.js';
import { refreshTokenTtlMs } from './tokens.js';

export const REFRESH_COOKIE_NAME = 'triply_refresh';
/** Sent only to the auth endpoints that need it. */
export const REFRESH_COOKIE_PATH = '/api/v1/auth';

function baseOptions(): CookieOptions {
  return {
    httpOnly: true,
    // SameSite=None requires Secure in every browser.
    secure: isProduction || env.AUTH_COOKIE_SAMESITE === 'none',
    sameSite: env.AUTH_COOKIE_SAMESITE,
    path: REFRESH_COOKIE_PATH,
  };
}

export function setRefreshCookie(res: Response, token: string): void {
  res.cookie(REFRESH_COOKIE_NAME, token, { ...baseOptions(), maxAge: refreshTokenTtlMs() });
}

export function clearRefreshCookie(res: Response): void {
  res.clearCookie(REFRESH_COOKIE_NAME, baseOptions());
}

/** Reads one cookie from the Cookie header (no cookie-parser dependency). */
export function readRefreshCookie(req: Request): string | undefined {
  const header = req.headers.cookie;
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index === -1) continue;
    if (part.slice(0, index).trim() === REFRESH_COOKIE_NAME) {
      const value = part.slice(index + 1).trim();
      try {
        return decodeURIComponent(value);
      } catch {
        return undefined;
      }
    }
  }
  return undefined;
}
