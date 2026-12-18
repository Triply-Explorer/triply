import type { Request, Response } from 'express';
import type { GeoapifySearchResult } from '../integrations/geoapify/geoapify.client.js';
import { searchPlacesByText } from '../services/placeSearch.service.js';
import type { ApiDataResponse } from '../types/api.js';
import type { Attribution } from '../types/weather.js';
import { placeSearchQuerySchema } from '../validators/placeSearch.validators.js';
import { parseOrThrow } from '../validators/validate.js';

/** GET /places/search?q=…&near=<destination id>&limit=… (🔐) */
export async function getPlaceSearch(
  req: Request,
  res: Response<ApiDataResponse<GeoapifySearchResult[], { count: number; attribution: Attribution[] }>>,
): Promise<void> {
  const { q, near, limit } = parseOrThrow(placeSearchQuerySchema, req.query, 'Invalid query parameters');
  const { results, attribution } = await searchPlacesByText(q, limit, near);
  res.status(200).json({ success: true, data: results, meta: { count: results.length, attribution } });
}
