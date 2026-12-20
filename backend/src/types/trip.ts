/** Trip DTOs (api-contract §7.3). Dates are `YYYY-MM-DD`, instants ISO 8601 in UTC. */

/** A city of a trip. `id` is the trip–city link (used to remove it); `cityId` is the Destination id (slug). */
export interface TripDestination {
  id: string;
  cityId: string;
  name: string;
  country: string;
  countryCode: string;
  continent: string;
  latitude: number;
  longitude: number;
  /** No stored city photo yet: always null (photos come from GET /destinations/:slug/images). */
  imageUrl: string | null;
  addedAt: string;
}

/** The signed-in user's role on a trip (api-contract §7.6). */
export type TripRole = 'owner' | 'editor' | 'viewer';

export interface Trip {
  id: string;
  name: string;
  startDate: string;
  endDate: string;
  coverImageUrl: string | null;
  /** In the order they were added. */
  destinations: TripDestination[];
  createdAt: string;
  updatedAt: string;
  /** The signed-in user's role: owner, or editor/viewer on a trip shared with them. */
  role: TripRole;
}
