import type { WeatherReport } from '../../types/weather.js';
import type { OpenMeteoForecast } from './openMeteo.schemas.js';
import { describeWeatherCode } from './weatherCodes.js';

/** Pure mapping from the validated provider response to TRIPLY's WeatherReport. */
export function toWeatherReport(forecast: OpenMeteoForecast): WeatherReport {
  const { current, daily } = forecast;
  return {
    timezone: forecast.timezone,
    units: { temperature: '°C', windSpeed: 'km/h', humidity: '%', precipitationProbability: '%' },
    current: {
      time: current.time,
      temperature: current.temperature_2m,
      apparentTemperature: current.apparent_temperature,
      humidity: current.relative_humidity_2m,
      windSpeed: current.wind_speed_10m,
      weatherCode: current.weather_code,
      ...describeWeatherCode(current.weather_code),
      isDay: current.is_day === 1,
    },
    daily: daily.time.map((date, i) => ({
      date,
      weatherCode: daily.weather_code[i]!,
      ...describeWeatherCode(daily.weather_code[i]!),
      temperatureMin: daily.temperature_2m_min[i]!,
      temperatureMax: daily.temperature_2m_max[i]!,
      precipitationProbability: daily.precipitation_probability_max[i] ?? null,
    })),
  };
}
