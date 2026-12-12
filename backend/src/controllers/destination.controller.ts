import type { Request, Response } from 'express';
import { findDestinationBySlug, listDestinations } from '../services/destination.service.js';
import type { ApiDataResponse, PageMeta } from '../types/api.js';
import type { Destination, DestinationDetail } from '../types/catalog.js';
import { AppError } from '../utils/AppError.js';
import { destinationListQuerySchema, isDestinationSlug } from '../validators/catalog.validators.js';
import { parseOrThrow } from '../validators/validate.js';
import { setPublicCatalogCache } from './catalogCache.js';

export async function getDestinations(req: Request, res: Response<ApiDataResponse<Destination[], PageMeta>>): Promise<void> {
  const query = parseOrThrow(destinationListQuerySchema, req.query, 'Invalid query parameters');
  const { items, total } = await listDestinations(query);

  setPublicCatalogCache(res);
  res.status(200).json({
    success: true,
    data: items,
    meta: { page: query.page, limit: query.limit, total, totalPages: Math.ceil(total / query.limit) },
  });
}

export async function getDestination(req: Request<{ slug: string }>, res: Response<ApiDataResponse<DestinationDetail>>): Promise<void> {
  const { slug } = req.params;
  const destination = isDestinationSlug(slug) ? await findDestinationBySlug(slug) : null;
  if (destination === null) {
    throw new AppError('Destination not found', 404, 'DESTINATION_NOT_FOUND');
  }

  setPublicCatalogCache(res);
  res.status(200).json({ success: true, data: destination });
}
