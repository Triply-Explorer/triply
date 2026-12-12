import { z } from 'zod';
import type { Attribution } from '../../types/weather.js';
import { ExternalServiceError } from '../externalServiceError.js';
import { type HttpJsonOptions, getJson } from '../httpJson.js';

const PROVIDER = 'Frankfurter';
const RATES_URL = 'https://api.frankfurter.dev/v2/rates';

const currency = z.string().regex(/^[A-Z]{3}$/);
export const frankfurterRatesSchema = z.array(
  z.object({ date: z.iso.date(), base: currency, quote: currency, rate: z.number().positive() }),
);

export interface LatestRates {
  base: string;
  date: string;
  rates: Record<string, number>;
}

/** Attribution is not required by Frankfurter but appreciated (frankfurter.dev FAQ). */
export const FRANKFURTER_ATTRIBUTION: Attribution = {
  provider: 'Frankfurter',
  text: 'Exchange rates: Frankfurter (frankfurter.dev)',
  url: 'https://frankfurter.dev/',
  license: null,
  licenseUrl: null,
};

export function buildRatesUrl(base: string, targets: string[]): URL {
  const url = new URL(RATES_URL);
  url.search = new URLSearchParams({ base, quotes: targets.join(',') }).toString();
  return url;
}

/**
 * Latest daily reference rates. Unknown currencies make Frankfurter answer 422; that surfaces as
 * ExternalServiceError with status 422 so the caller can turn it into a validation error.
 */
export async function fetchLatestRates(base: string, targets: string[], options: HttpJsonOptions = {}): Promise<LatestRates> {
  const body = await getJson(PROVIDER, buildRatesUrl(base, targets), options);
  const parsed = frankfurterRatesSchema.safeParse(body);
  if (!parsed.success || parsed.data.some((row) => row.base !== base)) {
    throw new ExternalServiceError(PROVIDER, 'BAD_RESPONSE');
  }

  const rates: Record<string, number> = {};
  let date = '';
  for (const row of parsed.data) {
    if (row.quote === base || !targets.includes(row.quote)) continue;
    rates[row.quote] = row.rate;
    if (row.date > date) date = row.date;
  }
  if (date === '') {
    throw new ExternalServiceError(PROVIDER, 'BAD_RESPONSE');
  }
  return { base, date, rates };
}
