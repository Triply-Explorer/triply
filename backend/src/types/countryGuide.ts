/** GET /countries/:code — a country guide (api-contract §5.4). */
import type { Country } from './catalog.js';

export interface CountryGuideCity {
  /** Destination id (slug). */
  id: string;
  name: string;
  population: number | null;
  isCapital: boolean;
  isFeatured: boolean;
  latitude: number;
  longitude: number;
}

export interface CountryGuideFood {
  id: string;
  name: string;
  description: string;
  /** The destination this dish is a speciality of, or null for a dish of the whole country. */
  city: { id: string; name: string } | null;
  sourceUrl: string | null;
}

export interface CountryGuide extends Country {
  /** Largest destinations first (at most 12). */
  topDestinations: CountryGuideCity[];
  /** Country dishes first, then city specialities, each by name. */
  localFoods: CountryGuideFood[];
}
