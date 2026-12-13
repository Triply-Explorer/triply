import type { PageMeta } from '../../lib/api/types.ts'

/** A destination as returned by GET /api/v1/destinations (api-contract §6.1). */
export interface Destination {
  /** Stable, URL-friendly identifier (the city slug), e.g. "new-york". */
  id: string
  name: string
  country: string
  /** ISO 3166-1 alpha-2 code, e.g. "TR". */
  countryCode: string
  continent: string
  /** Decimal degrees, positive = north. Used to place the city on the globe. */
  latitude: number
  /** Decimal degrees, positive = east. */
  longitude: number
  description: string
}

/**
 * The extra fields of GET /api/v1/destinations/:slug (api-contract §6.2) that the details
 * panel shows. Each one may be null: the panel then leaves that row out.
 */
export interface DestinationDetail extends Destination {
  /** Native spelling when it differs from the English name, e.g. "İzmir". */
  localName: string | null
  /** State or province, e.g. "İzmir Province". */
  adminRegion: string | null
  /** IANA time zone, e.g. "Europe/Istanbul". */
  timezone: string | null
  population: number | null
  isCapital: boolean | null
}

/** One page of a destination list together with the server's pagination metadata. */
export interface DestinationPage {
  items: Destination[]
  meta: PageMeta
}

/** What the user searches for. Empty query and country = the featured destinations. */
export interface DestinationSearch {
  query: string
  countryCode: string
  page: number
}

export interface CountryOption {
  code: string
  name: string
  /** Name of the national capital (GeoNames), used to mark capitals on the map; null if unknown. */
  capital: string | null
}
