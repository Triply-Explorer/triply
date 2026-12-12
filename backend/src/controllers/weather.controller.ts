import type { Request, Response } from 'express';
import { getDestinationWeather } from '../services/weather.service.js';
import type { ApiDataResponse } from '../types/api.js';
import type { WeatherMeta, WeatherReport } from '../types/weather.js';
import { AppError } from '../utils/AppError.js';
import { isDestinationSlug } from '../validators/catalog.validators.js';

export async function getWeather(req: Request<{ slug: string }>, res: Response<ApiDataResponse<WeatherReport, WeatherMeta>>): Promise<void> {
  const { slug } = req.params;
  const weather = isDestinationSlug(slug) ? await getDestinationWeather(slug) : null;
  if (weather === null) {
    throw new AppError('Destination not found', 404, 'DESTINATION_NOT_FOUND');
  }

  res.set('Cache-Control', 'public, max-age=300');
  res.status(200).json({ success: true, data: weather.report, meta: weather.meta });
}
