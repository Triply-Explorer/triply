import type { WeatherCondition } from '../integrations/openMeteo/weatherCodes.js';

export interface CurrentWeather {
  /** Local wall-clock time of the observation in the city's timezone ("2026-12-12T15:30"). */
  time: string;
  temperature: number;
  apparentTemperature: number;
  humidity: number;
  windSpeed: number;
  weatherCode: number;
  condition: WeatherCondition;
  description: string;
  isDay: boolean;
}

export interface DailyForecast {
  date: string;
  weatherCode: number;
  condition: WeatherCondition;
  description: string;
  temperatureMin: number;
  temperatureMax: number;
  /** Percent; null when the provider has no probability for that day. */
  precipitationProbability: number | null;
}

export interface WeatherReport {
  timezone: string;
  units: { temperature: '°C'; windSpeed: 'km/h'; humidity: '%'; precipitationProbability: '%' };
  current: CurrentWeather;
  daily: DailyForecast[];
}

export interface Attribution {
  provider: string;
  text: string;
  url: string;
  /** null when the provider publishes no licence for the data (e.g. Frankfurter, Geoapify credit). */
  license: string | null;
  licenseUrl: string | null;
}

export interface WeatherMeta {
  /** When the data was fetched from the provider (ISO 8601, UTC). */
  fetchedAt: string;
  attribution: Attribution[];
}
