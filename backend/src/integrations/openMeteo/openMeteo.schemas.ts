import { z } from 'zod';

/**
 * The parts of the Open-Meteo forecast response that TRIPLY uses (extra fields are ignored).
 * Units are requested explicitly (°C, km/h) and checked here, so a provider-side default
 * change cannot silently switch units.
 */
const finite = z.number().finite();
const weatherCode = z.number().int().min(0).max(99);

export const openMeteoForecastSchema = z
  .object({
    timezone: z.string().min(1),
    current_units: z.object({
      temperature_2m: z.literal('°C'),
      apparent_temperature: z.literal('°C'),
      wind_speed_10m: z.literal('km/h'),
      relative_humidity_2m: z.literal('%'),
    }),
    current: z.object({
      time: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/),
      temperature_2m: finite,
      apparent_temperature: finite,
      relative_humidity_2m: finite.min(0).max(100),
      wind_speed_10m: finite.min(0),
      weather_code: weatherCode,
      is_day: z.union([z.literal(0), z.literal(1)]),
    }),
    daily_units: z.object({
      temperature_2m_max: z.literal('°C'),
      temperature_2m_min: z.literal('°C'),
      precipitation_probability_max: z.literal('%'),
    }),
    daily: z.object({
      time: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).min(1),
      weather_code: z.array(weatherCode),
      temperature_2m_max: z.array(finite),
      temperature_2m_min: z.array(finite),
      // Open-Meteo returns null where a model has no probability for that day.
      precipitation_probability_max: z.array(finite.min(0).max(100).nullable()),
    }),
  })
  .refine(
    ({ daily }) =>
      [daily.weather_code, daily.temperature_2m_max, daily.temperature_2m_min, daily.precipitation_probability_max].every(
        (series) => series.length === daily.time.length,
      ),
    'daily arrays must have the same length',
  );

export type OpenMeteoForecast = z.infer<typeof openMeteoForecastSchema>;
