/** TRIPLY's own condition enum: the frontend never parses provider codes. */
export type WeatherCondition =
  | 'clear'
  | 'partly_cloudy'
  | 'cloudy'
  | 'fog'
  | 'drizzle'
  | 'rain'
  | 'snow'
  | 'thunderstorm'
  | 'unknown';

/** WMO weather interpretation codes as documented by Open-Meteo. */
const WMO_CODES: Readonly<Record<number, readonly [WeatherCondition, string]>> = {
  0: ['clear', 'Clear sky'],
  1: ['partly_cloudy', 'Mainly clear'],
  2: ['partly_cloudy', 'Partly cloudy'],
  3: ['cloudy', 'Overcast'],
  45: ['fog', 'Fog'],
  48: ['fog', 'Depositing rime fog'],
  51: ['drizzle', 'Light drizzle'],
  53: ['drizzle', 'Moderate drizzle'],
  55: ['drizzle', 'Dense drizzle'],
  56: ['drizzle', 'Light freezing drizzle'],
  57: ['drizzle', 'Dense freezing drizzle'],
  61: ['rain', 'Slight rain'],
  63: ['rain', 'Moderate rain'],
  65: ['rain', 'Heavy rain'],
  66: ['rain', 'Light freezing rain'],
  67: ['rain', 'Heavy freezing rain'],
  71: ['snow', 'Slight snowfall'],
  73: ['snow', 'Moderate snowfall'],
  75: ['snow', 'Heavy snowfall'],
  77: ['snow', 'Snow grains'],
  80: ['rain', 'Slight rain showers'],
  81: ['rain', 'Moderate rain showers'],
  82: ['rain', 'Violent rain showers'],
  85: ['snow', 'Slight snow showers'],
  86: ['snow', 'Heavy snow showers'],
  95: ['thunderstorm', 'Thunderstorm'],
  96: ['thunderstorm', 'Thunderstorm with slight hail'],
  99: ['thunderstorm', 'Thunderstorm with heavy hail'],
};

export function describeWeatherCode(code: number): { condition: WeatherCondition; description: string } {
  const entry = WMO_CODES[code];
  return entry ? { condition: entry[0], description: entry[1] } : { condition: 'unknown', description: 'Unknown' };
}
