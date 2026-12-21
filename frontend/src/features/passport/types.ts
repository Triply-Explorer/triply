/** The digital passport (backend/docs/api-contract.md §7.5). */

export interface PassportStamp {
  countryCode: string
  country: string
  flagEmoji: string | null
  continent: string | null
  /** YYYY-MM-DD, or null when not remembered. */
  firstVisitedOn: string | null
  stampedAt: string
  /**
   * TRIP: from a finished trip (api-contract §7.5): it follows the trip and cannot be removed
   * on its own. Missing on a stamp the app has just added (always MANUAL).
   */
  source?: 'MANUAL' | 'TRIP'
  tripId?: string | null
}

export interface PassportStats {
  countries: number
  totalCountries: number
  percentOfWorld: number
  continents: number
  continentsVisited: string[]
}

export interface Passport {
  stamps: PassportStamp[]
  stats: PassportStats
}
