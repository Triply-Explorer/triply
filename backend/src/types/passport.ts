/** Digital passport DTOs (api-contract §7.5). */

/** One visited country = one stamp. */
export interface PassportStamp {
  countryCode: string;
  country: string;
  flagEmoji: string | null;
  /** Display label ("Europe"), or null when the country has no continent in the catalog. */
  continent: string | null;
  /** YYYY-MM-DD printed on the stamp, or null when not remembered. */
  firstVisitedOn: string | null;
  source: 'MANUAL' | 'TRIP';
  tripId: string | null;
  /** When the stamp was added (ISO 8601, UTC). */
  stampedAt: string;
}

export interface PassportStats {
  countries: number;
  /** Countries and territories in the Triply catalog (the denominator of `percentOfWorld`). */
  totalCountries: number;
  /** visited / totalCountries × 100, one decimal. */
  percentOfWorld: number;
  continents: number;
  /** Display labels, alphabetical. */
  continentsVisited: string[];
}

export interface Passport {
  /** Oldest stamp first, like the pages of a passport. */
  stamps: PassportStamp[];
  stats: PassportStats;
}
