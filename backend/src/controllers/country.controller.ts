import type { Request, Response } from 'express';
import { listCountries } from '../services/country.service.js';
import type { ApiDataResponse } from '../types/api.js';
import type { Country } from '../types/catalog.js';
import { countryListQuerySchema } from '../validators/catalog.validators.js';
import { parseOrThrow } from '../validators/validate.js';
import { setPublicCatalogCache } from './catalogCache.js';

/** Not paginated: the full list is about 250 rows (api-contract §5.3). */
export async function getCountries(req: Request, res: Response<ApiDataResponse<Country[], { total: number }>>): Promise<void> {
  const query = parseOrThrow(countryListQuerySchema, req.query, 'Invalid query parameters');
  const countries = await listCountries(query);

  setPublicCatalogCache(res);
  res.status(200).json({ success: true, data: countries, meta: { total: countries.length } });
}
