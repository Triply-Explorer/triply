import type { NextFunction, Request, Response } from 'express';
import { AppError } from '../utils/AppError.js';
import { isTrustedOrigin } from './trustedOrigin.js';

/** Custom header a cross-site form or <img> cannot send without passing the CORS preflight. */
export const CSRF_HEADER = 'x-requested-with';
export const CSRF_HEADER_VALUE = 'XMLHttpRequest';

function requestOrigin(req: Request): string | undefined {
  const origin = req.get('origin');
  if (origin) return origin;
  const referer = req.get('referer');
  if (!referer) return undefined;
  try {
    return new URL(referer).origin;
  } catch {
    return undefined;
  }
}

/**
 * CSRF protection for the endpoints that read or set the refresh cookie (all of /auth).
 * Two independent checks (OWASP CSRF Cheat Sheet): the Origin (or Referer) must be trusted
 * (isTrustedOrigin: CLIENT_URL, plus CLIENT_ORIGIN_PATTERN on staging only), and the custom
 * X-Requested-With header must be present. A request without Origin and Referer is refused.
 * SameSite on the cookie is a third layer.
 */
export function requireTrustedOrigin(req: Request, _res: Response, next: NextFunction): void {
  const origin = requestOrigin(req);
  if (!isTrustedOrigin(origin) || req.get(CSRF_HEADER) !== CSRF_HEADER_VALUE) {
    throw new AppError('Request origin not allowed', 403, 'FORBIDDEN');
  }
  next();
}
