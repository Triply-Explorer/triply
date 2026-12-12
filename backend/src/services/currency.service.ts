import { ExternalServiceError } from '../integrations/externalServiceError.js';
import { FRANKFURTER_ATTRIBUTION, type LatestRates, fetchLatestRates } from '../integrations/frankfurter/frankfurter.client.js';
import type { CurrencyRates, CurrencyRatesMeta } from '../types/destinationExtras.js';
import { AppError } from '../utils/AppError.js';
import { TtlCache } from '../utils/ttlCache.js';

/** Rates are published once a working day; Frankfurter encourages caching. */
export const RATES_CACHE_TTL_MS = 60 * 60 * 1000;
export const RATES_CACHE_MAX_ENTRIES = 200;

const cache = new TtlCache<{ rates: LatestRates; fetchedAt: string }>(RATES_CACHE_TTL_MS, RATES_CACHE_MAX_ENTRIES);

export function clearRatesCache(): void {
  cache.clear();
}

/** Latest rates from `base` to each target. Unknown currencies → 400; provider failures → 502. */
export async function getLatestRates(base: string, targets: string[]): Promise<{ data: CurrencyRates; meta: CurrencyRatesMeta }> {
  try {
    const { rates, fetchedAt } = await cache.getOrLoad(`${base}|${targets.join(',')}`, async () => ({
      rates: await fetchLatestRates(base, targets),
      fetchedAt: new Date().toISOString(),
    }));
    return { data: { ...rates, rates: { ...rates.rates } }, meta: { fetchedAt, attribution: [{ ...FRANKFURTER_ATTRIBUTION }] } };
  } catch (error) {
    if (error instanceof ExternalServiceError && (error.status === 422 || error.status === 404)) {
      throw new AppError('Invalid query parameters', 400, 'VALIDATION_ERROR', [{ field: 'currency', message: 'Unsupported currency' }]);
    }
    throw error;
  }
}
