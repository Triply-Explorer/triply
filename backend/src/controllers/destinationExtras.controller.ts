import type { Request, Response } from 'express';
import { findRandomDestination } from '../services/destination.service.js';
import { getDestinationImages } from '../services/images.service.js';
import { getDestinationPlaces } from '../services/places.service.js';
import { getDestinationTime } from '../services/time.service.js';
import type { ApiDataResponse } from '../types/api.js';
import type { Destination } from '../types/catalog.js';
import type { DestinationImage, DestinationTime, ImagesMeta, Place, PlacesMeta } from '../types/destinationExtras.js';
import { AppError } from '../utils/AppError.js';
import { isDestinationSlug } from '../validators/catalog.validators.js';
import { placesQuerySchema, randomDestinationQuerySchema } from '../validators/destinationExtras.validators.js';
import { parseOrThrow } from '../validators/validate.js';
import { setPublicCatalogCache } from './catalogCache.js';

const notFound = () => new AppError('Destination not found', 404, 'DESTINATION_NOT_FOUND');

export async function getImages(req: Request<{ slug: string }>, res: Response<ApiDataResponse<DestinationImage[], ImagesMeta>>): Promise<void> {
  const result = isDestinationSlug(req.params.slug) ? await getDestinationImages(req.params.slug) : null;
  if (result === null) throw notFound();
  setPublicCatalogCache(res);
  res.status(200).json({ success: true, data: result.images, meta: result.meta });
}

export async function getPlaces(req: Request<{ slug: string }>, res: Response<ApiDataResponse<Place[], PlacesMeta>>): Promise<void> {
  const { slug } = req.params;
  if (!isDestinationSlug(slug)) throw notFound();
  const { category, limit, radius, expand } = parseOrThrow(placesQuerySchema, req.query, 'Invalid query parameters');
  const result = await getDestinationPlaces(slug, { categories: category, limit, radius, expand: expand === 'area' });
  if (result === null) throw notFound();
  // A "pending" answer is asked again in a few seconds: no cache may keep it.
  if (result.meta.area === 'pending') res.set('Cache-Control', 'no-store');
  else setPublicCatalogCache(res);
  res.status(200).json({ success: true, data: result.places, meta: result.meta });
}

export async function getTime(req: Request<{ slug: string }>, res: Response<ApiDataResponse<DestinationTime>>): Promise<void> {
  const time = isDestinationSlug(req.params.slug) ? await getDestinationTime(req.params.slug) : null;
  if (time === null) throw notFound();
  res.set('Cache-Control', 'no-store');
  res.status(200).json({ success: true, data: time });
}

export async function getRandomDestination(req: Request, res: Response<ApiDataResponse<Destination>>): Promise<void> {
  const filters = parseOrThrow(randomDestinationQuerySchema, req.query, 'Invalid query parameters');
  const destination = await findRandomDestination(filters);
  if (destination === null) throw notFound();
  res.set('Cache-Control', 'no-store');
  res.status(200).json({ success: true, data: destination });
}
