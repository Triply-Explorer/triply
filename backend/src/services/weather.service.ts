import { prisma } from '../config/database.js';
import { FORECAST_DAYS, OPEN_METEO_ATTRIBUTION, fetchForecast } from '../integrations/openMeteo/openMeteo.client.js';
import type { WeatherMeta, WeatherReport } from '../types/weather.js';
import { TtlCache } from '../utils/ttlCache.js';

export const WEATHER_CACHE_TTL_MS = 15 * 60 * 1000;
export const WEATHER_CACHE_MAX_ENTRIES = 500;

export interface DestinationWeather {
  report: WeatherReport;
  meta: WeatherMeta;
}

const cache = new TtlCache<DestinationWeather>(WEATHER_CACHE_TTL_MS, WEATHER_CACHE_MAX_ENTRIES);

/** Test helper: forget cached forecasts. */
export function clearWeatherCache(): void {
  cache.clear();
}

/**
 * Current weather and a 7-day forecast for a destination, or null for an unknown slug.
 * The city's own coordinates and IANA timezone are used; results are cached for 15 minutes.
 * Provider failures surface as ExternalServiceError (→ 502 UPSTREAM_ERROR).
 */
export async function getDestinationWeather(slug: string): Promise<DestinationWeather | null> {
  const city = await prisma.city.findUnique({
    where: { slug },
    select: { latitude: true, longitude: true, timezone: true },
  });
  if (city === null) {
    return null;
  }

  const key = `${city.latitude.toFixed(4)},${city.longitude.toFixed(4)},${city.timezone},${FORECAST_DAYS}`;
  return cache.getOrLoad(key, async () => ({
    report: await fetchForecast(city),
    meta: { fetchedAt: new Date().toISOString(), attribution: [{ ...OPEN_METEO_ATTRIBUTION }] },
  }));
}
