import type { SupportedPlaceCategory } from '../integrations/geoapify/geoapify.client.js';
import type { CityImage } from './catalog.js';
import type { Attribution } from './weather.js';

/** CityImage (api-contract §6.2) plus Unsplash fields; photographer credit must be displayed. */
export interface DestinationImage extends CityImage {
  id: string;
  provider: 'unsplash';
  thumbnailUrl: string;
  width: number;
  height: number;
  color: string | null;
  blurHash: string | null;
  photographer: { name: string; username: string; profileUrl: string };
}

export interface ImagesMeta {
  unsplash: 'ok' | 'not_configured' | 'unavailable';
  attribution: Attribution[];
}

/** Place (api-contract §6.4) plus distance from the city centre. */
export interface Place {
  id: string;
  name: string;
  localName: string | null;
  category: SupportedPlaceCategory;
  description: string | null;
  address: string | null;
  latitude: number;
  longitude: number;
  distance: number;
  source: { provider: 'openstreetmap'; attribution: string };
}

/** `expand=area` only: "pending" (searching the whole area; ask again), "complete", "unavailable". */
export type PlacesAreaStatus = 'pending' | 'complete' | 'unavailable';

export interface PlacesMeta {
  categories: SupportedPlaceCategory[];
  radius: number;
  limit: number;
  count: number;
  /** Present with `expand=area` only. */
  area?: PlacesAreaStatus;
  /** The searched area's name ("Aydın") once the area search is merged in, otherwise null. */
  areaName?: string | null;
  attribution: Attribution[];
}

export interface DestinationTime {
  id: string;
  timezone: string;
  localDate: string;
  localTime: string;
  localDateTime: string;
  weekday: string;
  utcOffset: string;
  utcOffsetMinutes: number;
  utcDateTime: string;
}

export interface CurrencyRates {
  base: string;
  date: string;
  rates: Record<string, number>;
}

export interface CurrencyRatesMeta {
  fetchedAt: string;
  attribution: Attribution[];
}
