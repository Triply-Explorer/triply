import { env } from '../config/env.js';

/**
 * The one place that decides which browser origins the API trusts, used by both CORS and the
 * CSRF check so the two can never disagree.
 *
 * - Every environment: an exact match with one of the CLIENT_URL origins.
 * - Staging only: also a full match of CLIENT_ORIGIN_PATTERN (the Vercel Preview addresses).
 *   The environment loader already refuses a pattern outside APP_ENV=staging; the APP_ENV check
 *   here is a second, independent guard.
 */
export function isTrustedOrigin(origin: string | undefined): boolean {
  if (origin === undefined || origin === '') return false;
  if (env.CLIENT_URL.includes(origin)) return true;

  const pattern = env.CLIENT_ORIGIN_PATTERN;
  if (env.APP_ENV !== 'staging' || pattern === undefined) return false;
  // Only a bare origin (scheme, host, optional port), exactly as a browser sends it.
  if (!isBareOrigin(origin)) return false;
  return pattern.test(origin);
}

function isBareOrigin(value: string): boolean {
  try {
    return new URL(value).origin === value;
  } catch {
    return false;
  }
}
