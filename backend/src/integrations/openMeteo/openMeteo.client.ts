import type { WeatherReport } from '../../types/weather.js';
import { ExternalServiceError } from '../externalServiceError.js';
import { DEFAULT_EXTERNAL_TIMEOUT_MS, getJson, type HttpJsonOptions } from '../httpJson.js';
import { toWeatherReport } from './openMeteo.mapper.js';
import { openMeteoForecastSchema } from './openMeteo.schemas.js';

const PROVIDER = 'open-meteo';
const FORECAST_URL = 'https://api.open-meteo.com/v1/forecast';
export const OPEN_METEO_TIMEOUT_MS = DEFAULT_EXTERNAL_TIMEOUT_MS;
export const FORECAST_DAYS = 7;

export const OPEN_METEO_ATTRIBUTION = {
  provider: 'Open-Meteo',
  text: 'Weather data by Open-Meteo.com',
  url: 'https://open-meteo.com/',
  license: 'CC BY 4.0',
  licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
} as const;

export interface ForecastRequest {
  latitude: number;
  longitude: number;
  timezone: string;
}

export function buildForecastUrl({ latitude, longitude, timezone }: ForecastRequest): URL {
  const url = new URL(FORECAST_URL);
  url.search = new URLSearchParams({
    latitude: latitude.toFixed(4),
    longitude: longitude.toFixed(4),
    timezone,
    forecast_days: String(FORECAST_DAYS),
    current: 'temperature_2m,apparent_temperature,relative_humidity_2m,wind_speed_10m,weather_code,is_day',
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max',
    temperature_unit: 'celsius',
    wind_speed_unit: 'kmh',
  }).toString();
  return url;
}

/** One forecast call: timeout, status check, Zod validation, mapping. Throws ExternalServiceError only. */
export async function fetchForecast(request: ForecastRequest, options: HttpJsonOptions = {}): Promise<WeatherReport> {
  const body = await getJson(PROVIDER, buildForecastUrl(request), { timeoutMs: OPEN_METEO_TIMEOUT_MS, ...options });
  const parsed = openMeteoForecastSchema.safeParse(body);
  if (!parsed.success) {
    throw new ExternalServiceError(PROVIDER, 'BAD_RESPONSE');
  }
  return toWeatherReport(parsed.data);
}
