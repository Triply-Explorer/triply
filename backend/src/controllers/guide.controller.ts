import type { Request, Response } from 'express';
import { getDestinationGuide } from '../services/guide.service.js';
import type { ApiDataResponse } from '../types/api.js';
import type { DestinationGuide, GuideMeta } from '../types/guide.js';
import { AppError } from '../utils/AppError.js';
import { isDestinationSlug } from '../validators/catalog.validators.js';
import { setPublicCatalogCache } from './catalogCache.js';

export async function getGuide(req: Request<{ slug: string }>, res: Response<ApiDataResponse<DestinationGuide, GuideMeta>>): Promise<void> {
  const { slug } = req.params;
  const result = isDestinationSlug(slug) ? await getDestinationGuide(slug) : null;
  if (result === null) {
    throw new AppError('Destination not found', 404, 'DESTINATION_NOT_FOUND');
  }

  setPublicCatalogCache(res);
  res.status(200).json({ success: true, data: result.guide, meta: result.meta });
}
