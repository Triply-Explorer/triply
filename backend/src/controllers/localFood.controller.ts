import type { Request, Response } from 'express';
import { listDestinationFoods } from '../services/localFood.service.js';
import type { ApiDataResponse } from '../types/api.js';
import type { DestinationFood } from '../types/catalog.js';
import { AppError } from '../utils/AppError.js';
import { isDestinationSlug } from '../validators/catalog.validators.js';
import { setPublicCatalogCache } from './catalogCache.js';

/** GET /destinations/:slug/foods: curated local dishes (city specialities first). */
export async function getFoods(req: Request<{ slug: string }>, res: Response<ApiDataResponse<DestinationFood[]>>): Promise<void> {
  const { slug } = req.params;
  const foods = isDestinationSlug(slug) ? await listDestinationFoods(slug) : null;
  if (foods === null) {
    throw new AppError('Destination not found', 404, 'DESTINATION_NOT_FOUND');
  }
  setPublicCatalogCache(res);
  res.status(200).json({ success: true, data: foods });
}
