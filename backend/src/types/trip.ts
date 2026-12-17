/** Trip DTOs (api-contract §7.3, §7.6–§7.9). Dates are `YYYY-MM-DD`, instants ISO 8601 in UTC. */

/** OWNER: trips.user_id. EDITOR / VIEWER: a member (trip_members). */
export type TripRole = 'OWNER' | 'EDITOR' | 'VIEWER';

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

export interface Trip {
  id: string;
  name: string;
  startDate: string;
  endDate: string;
  coverImageUrl: string | null;
  /** The signed-in user's role on this trip. */
  role: TripRole;
  owner: { displayName: string };
  /** In the trip's order (reorderable). */
  destinations: TripDestination[];
  createdAt: string;
  updatedAt: string;
}

/** Metadata of a stop photo; the image itself is served by the photo endpoint. */
export interface StopPhoto {
  id: string;
  contentType: string;
  byteSize: number;
  createdAt: string;
}

export interface TripStop {
  id: string;
  dayNumber: number;
  /** 0-based order within the day. */
  position: number;
  name: string;
  note: string | null;
  /** Local time HH:MM, or null. */
  startTime: string | null;
  address: string | null;
  latitude: number | null;
  longitude: number | null;
  /** Trip–city link this stop belongs to (TripDestination.id), or null. */
  destinationId: string | null;
  photos: StopPhoto[];
  createdAt: string;
  updatedAt: string;
}

export interface TripDay {
  /** 1 = the start date. */
  dayNumber: number;
  date: string;
  stops: TripStop[];
}

/** GET /trips/:tripId: the trip with its day-by-day itinerary. */
export interface TripDetail extends Trip {
  days: TripDay[];
}
