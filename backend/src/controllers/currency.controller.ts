import type { Request, Response } from 'express';
import { getLatestRates } from '../services/currency.service.js';
import type { ApiDataResponse } from '../types/api.js';
import type { CurrencyRates, CurrencyRatesMeta } from '../types/destinationExtras.js';
import { ratesQuerySchema } from '../validators/destinationExtras.validators.js';
import { parseOrThrow } from '../validators/validate.js';
import { setPublicCatalogCache } from './catalogCache.js';

export async function getRates(req: Request, res: Response<ApiDataResponse<CurrencyRates, CurrencyRatesMeta>>): Promise<void> {
  const { base, targets } = parseOrThrow(ratesQuerySchema, req.query, 'Invalid query parameters');
  const result = await getLatestRates(base, targets);
  setPublicCatalogCache(res);
  res.status(200).json({ success: true, data: result.data, meta: result.meta });
}
