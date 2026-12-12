/** Public catalog DTOs (api-contract §6). `Destination` matches the frontend interface exactly. */

export interface Destination {
  id: string;
  name: string;
  country: string;
  countryCode: string;
  continent: string;
  latitude: number;
  longitude: number;
  description: string;
}

export interface CityImage {
  url: string;
  altText: string;
  attribution: string | null;
  license: string | null;
  sourceUrl: string | null;
}

export interface LocalFood {
  id: string;
  name: string;
  description: string;
  imageUrl: string | null;
  imageAttribution: string | null;
}

export interface DestinationDetail extends Destination {
  localName: string | null;
  adminRegion: string | null;
  timezone: string;
  /** GeoNames population; null when unknown. */
  population: number | null;
  isCapital: boolean;
  isFeatured: boolean;
  /** No image table yet: always empty for now. */
  images: CityImage[];
  /** No local food table yet: always empty for now. */
  localFoods: LocalFood[];
}

export interface Country {
  code: string;
  name: string;
  /** Primary continent label (GeoNames); null when unknown. */
  continent: string | null;
  destinationCount: number;
  capital: string | null;
  /** ISO 4217 code and English name; null when unknown. */
  currency: { code: string; name: string | null } | null;
  /** Language tags in GeoNames order ("tr-TR", "ku"). */
  languages: string[];
  /** Computed from the code ("🇹🇷"). */
  flagEmoji: string | null;
}
