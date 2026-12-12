import type { Request, Response } from 'express';
import { authOf } from '../middleware/requireAuth.js';
import { addFavorite, listFavorites, removeFavorite } from '../services/favorite.service.js';
import type { ApiDataResponse, PageMeta } from '../types/api.js';
import type { Destination } from '../types/catalog.js';
import { AppError } from '../utils/AppError.js';
import { isDestinationSlug, pageQuerySchema } from '../validators/catalog.validators.js';
import { parseOrThrow } from '../validators/validate.js';

function slugOf(req: Request<{ slug: string }>): string {
  const { slug } = req.params;
  if (!isDestinationSlug(slug)) throw new AppError('Destination not found', 404, 'DESTINATION_NOT_FOUND');
  return slug;
}

export async function getFavorites(req: Request, res: Response<ApiDataResponse<Destination[], PageMeta>>): Promise<void> {
  const { page, limit } = parseOrThrow(pageQuerySchema, req.query, 'Invalid query parameters');
  const { items, total } = await listFavorites(authOf(res).userId, page, limit);
  res.status(200).json({ success: true, data: items, meta: { page, limit, total, totalPages: Math.ceil(total / limit) } });
}

/** 201 when added, 200 when it already was a favorite. */
export async function putFavorite(req: Request<{ slug: string }>, res: Response<ApiDataResponse<Destination>>): Promise<void> {
  const { created, destination } = await addFavorite(authOf(res).userId, slugOf(req));
  res.status(created ? 201 : 200).json({ success: true, data: destination });
}

export async function deleteFavorite(req: Request<{ slug: string }>, res: Response): Promise<void> {
  await removeFavorite(authOf(res).userId, slugOf(req));
  res.status(204).end();
}
