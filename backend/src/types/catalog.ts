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

/**
 * "city": a speciality of this destination; "region": a dish of its region (in Türkiye its
 * province); "country": a dish of its whole country.
 */
export type FoodScope = 'city' | 'region' | 'country';

/** GET /destinations/:slug/foods (api-contract §7.4): a LocalFood with its scope and reference. */
export interface DestinationFood extends LocalFood {
  scope: FoodScope;
  /** The region's display name ("Aydın") when scope is "region", otherwise null. */
  region: string | null;
  /** Where to read more: a registry record or an article (older dishes: a Wikipedia lookup). */
  sourceUrl: string | null;
  /** 1 = this destination's most famous dish or product (curated), null when not featured. */
  featuredRank: number | null;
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
  /** Always empty here: the curated dishes come from GET /destinations/:slug/foods. */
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
