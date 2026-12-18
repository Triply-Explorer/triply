/** The digital passport (backend/docs/api-contract.md §7.5). */

export interface PassportStamp {
  countryCode: string
  country: string
  flagEmoji: string | null
  continent: string | null
  /** YYYY-MM-DD, or null when not remembered. */
  firstVisitedOn: string | null
  stampedAt: string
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
