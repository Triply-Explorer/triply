// Provisional frontend model. Not the final API contract: to be agreed with the backend.
export interface Destination {
  /** Stable, URL-friendly identifier, e.g. "new-york". */
  id: string
  name: string
  country: string
  /** ISO 3166-1 alpha-2 code, e.g. "TR". */
  countryCode: string
  continent: string
  /** Decimal degrees, positive = north. Used later to place the city on the globe. */
  latitude: number
  /** Decimal degrees, positive = east. */
  longitude: number
  description: string
}

export interface CountryOption {
  code: string
  name: string
}
