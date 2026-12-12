import { env } from '../config/env.js';
import { ExternalServiceError } from './externalServiceError.js';

export const DEFAULT_EXTERNAL_TIMEOUT_MS = 3_000;

export interface HttpJsonOptions {
  fetch?: typeof fetch;
  timeoutMs?: number;
  /** Extra request headers (e.g. provider authorization). Never logged. */
  headers?: Record<string, string>;
}

/**
 * User-Agent for outbound calls. Wikimedia's User-Agent policy asks for contact information;
 * it comes from EXTERNAL_API_CONTACT and is never hard-coded.
 */
export function externalUserAgent(contact: string | undefined = env.EXTERNAL_API_CONTACT): string {
  return contact ? `TRIPLY/0.1 (${contact})` : 'TRIPLY/0.1';
}

function isAbort(error: unknown): boolean {
  return error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
}

/**
 * GET a JSON document with a timeout (covering headers and body). Throws ExternalServiceError only:
 * TIMEOUT, RATE_LIMITED (429), UNAVAILABLE (network or other non-2xx) or BAD_RESPONSE (not JSON).
 */
export async function getJson(provider: string, url: URL, options: HttpJsonOptions = {}): Promise<unknown> {
  const fetchFn = options.fetch ?? fetch;
  const signal = AbortSignal.timeout(options.timeoutMs ?? DEFAULT_EXTERNAL_TIMEOUT_MS);

  let response: Response;
  try {
    response = await fetchFn(url, {
      headers: { Accept: 'application/json', 'User-Agent': externalUserAgent(), ...options.headers },
      signal,
    });
  } catch (error) {
    throw new ExternalServiceError(provider, isAbort(error) ? 'TIMEOUT' : 'UNAVAILABLE');
  }

  if (!response.ok) {
    throw new ExternalServiceError(provider, response.status === 429 ? 'RATE_LIMITED' : 'UNAVAILABLE', response.status);
  }

  try {
    return await response.json();
  } catch (error) {
    throw new ExternalServiceError(provider, isAbort(error) ? 'TIMEOUT' : 'BAD_RESPONSE');
  }
}
