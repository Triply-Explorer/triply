/**
 * Trips and their destinations (api-contract §7.3). Every query is scoped to the signed-in
 * user: the owner and the trip's members (tripAccess.ts) see it; for anyone else a trip
 * answers exactly like a trip that does not exist (404).
 *
 * Dates and instants are formatted by PostgreSQL (to_char), so the API output never depends
 * on the database session time zone or on how the driver parses DATE values.
 */
import { prisma } from '../config/database.js';
import { Prisma } from '../generated/prisma/client.js';
import type { SharedTrip } from '../types/collaboration.js';
import type { Trip, TripDestination, TripDetail, TripRole } from '../types/trip.js';
import { AppError } from '../utils/AppError.js';
import { continentLabel } from '../utils/continent.js';
import type { CreateTripBody, UpdateTripBody } from '../validators/trip.validators.js';
import { dayCountOf, daysOf, lastDayWithStops } from './itinerary.service.js';
import { type Db, canSeeSql, requireTripRole, roleSql, touchTrip, tripNotFound } from './tripAccess.js';

export interface TripPage {
  items: Trip[];
  total: number;
}

const destinationNotFound = () => new AppError('Destination not found', 404, 'DESTINATION_NOT_FOUND');
const linkNotFound = () => new AppError('Trip destination not found', 404, 'RESOURCE_NOT_FOUND');

/** ISO 8601 in UTC with milliseconds, like Date.toISOString(). */
const iso = (column: Prisma.Sql) =>
  Prisma.sql`to_char(${column} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;
const ymd = (column: Prisma.Sql) => Prisma.sql`to_char(${column}, 'YYYY-MM-DD')`;

interface TripRow {
  id: string;
  name: string;
  start_date: string;
  end_date: string;
  cover_image_url: string | null;
  role: TripRole;
  owner_name: string;
  created_at: string;
  updated_at: string;
}

interface DestinationLinkRow {
  id: string;
  trip_id: string;
  slug: string;
  name: string;
  country_name: string;
  country_code: string;
  continent: string;
  latitude: number;
  longitude: number;
  added_at: string;
}

/** Columns of trip row `t` as seen by `userId` (who must have access to it). */
const tripColumns = (userId: string) => Prisma.sql`
  t.id, t.name, ${ymd(Prisma.sql`t.start_date`)} AS start_date, ${ymd(Prisma.sql`t.end_date`)} AS end_date,
  t.cover_image_url, ${roleSql(userId)} AS role,
  (SELECT o.display_name FROM users o WHERE o.id = t.user_id) AS owner_name,
  ${iso(Prisma.sql`t.created_at`)} AS created_at, ${iso(Prisma.sql`t.updated_at`)} AS updated_at`;

const DESTINATION_COLUMNS = Prisma.sql`
  d.id, d.trip_id, c.slug, c.name, co.name AS country_name, c.country_code, c.continent::text AS continent,
  c.latitude, c.longitude, ${iso(Prisma.sql`d.created_at`)} AS added_at`;

function toTripDestination(row: DestinationLinkRow): TripDestination {
  return {
    id: row.id,
    cityId: row.slug,
    name: row.name,
    country: row.country_name,
    countryCode: row.country_code,
    continent: continentLabel(row.continent),
    latitude: row.latitude,
    longitude: row.longitude,
    imageUrl: null,
    addedAt: row.added_at,
  };
}

function toTrip(row: TripRow, destinations: TripDestination[]): Trip {
  return {
    id: row.id,
    name: row.name,
    startDate: row.start_date,
    endDate: row.end_date,
    coverImageUrl: row.cover_image_url,
    role: row.role,
    owner: { displayName: row.owner_name },
    destinations,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** Destinations of several trips in one query, in each trip's order. */
async function destinationsOf(db: Db, tripIds: string[]): Promise<Map<string, TripDestination[]>> {
  const byTrip = new Map<string, TripDestination[]>(tripIds.map((id) => [id, []]));
  if (tripIds.length === 0) return byTrip;
  const rows = await db.$queryRaw<DestinationLinkRow[]>`
    SELECT ${DESTINATION_COLUMNS}
    FROM trip_destinations d
    JOIN cities c ON c.id = d.city_id
    JOIN countries co ON co.code = c.country_code
    WHERE d.trip_id IN (${Prisma.join(tripIds.map((id) => Prisma.sql`${id}::uuid`))})
    ORDER BY d.trip_id, d.position, d.created_at, d.id`;
  for (const row of rows) byTrip.get(row.trip_id)?.push(toTripDestination(row));
  return byTrip;
}

/** The trip as the user sees it (owner or member); 404 otherwise. */
export async function findTripFor(db: Db, userId: string, tripId: string): Promise<Trip> {
  const rows = await db.$queryRaw<TripRow[]>`
    SELECT ${tripColumns(userId)} FROM trips t WHERE t.id = ${tripId}::uuid AND ${canSeeSql(userId)}`;
  const row = rows[0];
  if (row === undefined) throw tripNotFound();
  const destinations = await destinationsOf(db, [row.id]);
  return toTrip(row, destinations.get(row.id) ?? []);
}

/** Catalog ids (UUID) of the given slugs, in the given order. 404 if any slug is unknown. */
async function cityIdsOf(db: Db, slugs: string[]): Promise<string[]> {
  if (slugs.length === 0) return [];
  const rows = await db.$queryRaw<{ id: string; slug: string }[]>`
    SELECT id, slug FROM cities WHERE slug IN (${Prisma.join(slugs)})`;
  const bySlug = new Map(rows.map((row) => [row.slug, row.id]));
  return slugs.map((slug) => {
    const id = bySlug.get(slug);
    if (id === undefined) throw destinationNotFound();
    return id;
  });
}

/**
 * Appends one trip–city link at the end of the trip's order. clock_timestamp() (not the
 * transaction's now()) gives every link of a multi-city create its own time.
 * Returns undefined when the city is already in the trip. Callers hold the trip row lock.
 */
async function insertLink(tx: Prisma.TransactionClient, tripId: string, cityId: string): Promise<string | undefined> {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    INSERT INTO trip_destinations (trip_id, city_id, position, created_at)
    VALUES (
      ${tripId}::uuid, ${cityId}::uuid,
      (SELECT coalesce(max(position) + 1, 0) FROM trip_destinations WHERE trip_id = ${tripId}::uuid),
      clock_timestamp())
    ON CONFLICT (trip_id, city_id) DO NOTHING
    RETURNING id`;
  return rows[0]?.id;
}

/** The user's own and shared trips by start date, then id (oldest first), with their destinations. */
export async function listTrips(userId: string, page: number, limit: number): Promise<TripPage> {
  const offset = (page - 1) * limit;
  const [rows, counts] = await Promise.all([
    prisma.$queryRaw<TripRow[]>`
      SELECT ${tripColumns(userId)} FROM trips t
      WHERE ${canSeeSql(userId)}
      ORDER BY t.start_date, t.id
      LIMIT ${limit}::int OFFSET ${offset}::int`,
    prisma.$queryRaw<{ total: number }[]>`SELECT count(*)::int AS total FROM trips t WHERE ${canSeeSql(userId)}`,
  ]);
  const destinations = await destinationsOf(prisma, rows.map((row) => row.id));
  return {
    items: rows.map((row) => toTrip(row, destinations.get(row.id) ?? [])),
    total: counts[0]?.total ?? 0,
  };
}

/** The trip with its day-by-day itinerary, read in one snapshot. */
export function getTrip(userId: string, tripId: string): Promise<TripDetail> {
  return prisma.$transaction(
    async (tx) => {
      const trip = await findTripFor(tx, userId, tripId);
      return { ...trip, days: await daysOf(tx, trip.id, trip.startDate, trip.endDate) };
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
  );
}

/**
 * Inserts the trip and its destinations (in the given order) inside the caller's transaction.
 * Returns the trip id and the destination link id of every city slug.
 */
export async function insertTripTx(
  tx: Prisma.TransactionClient,
  userId: string,
  body: CreateTripBody,
): Promise<{ tripId: string; linkIdBySlug: Map<string, string> }> {
  const cityIds = await cityIdsOf(tx, body.cityIds);
  const inserted = await tx.$queryRaw<{ id: string }[]>`
    INSERT INTO trips (user_id, name, start_date, end_date, cover_image_url)
    VALUES (${userId}::uuid, ${body.name}, ${body.startDate}::date, ${body.endDate}::date, ${body.coverImageUrl})
    RETURNING id`;
  const tripId = inserted[0]!.id;
  const linkIdBySlug = new Map<string, string>();
  for (const [index, cityId] of cityIds.entries()) {
    const linkId = await insertLink(tx, tripId, cityId);
    if (linkId !== undefined) linkIdBySlug.set(body.cityIds[index]!, linkId);
  }
  return { tripId, linkIdBySlug };
}

/** Creates the trip and its destinations in one transaction: an unknown city leaves nothing behind. */
export function createTrip(userId: string, body: CreateTripBody): Promise<Trip> {
  return prisma.$transaction(async (tx) => {
    const { tripId } = await insertTripTx(tx, userId, body);
    return findTripFor(tx, userId, tripId);
  });
}

/**
 * Changes name, dates and cover only (owner or editor); the destinations stay. Fields not sent
 * keep their values. Stops keep their day numbers, so they move with the start date; a trip
 * cannot become shorter than its last day with stops (409).
 */
export function updateTrip(userId: string, tripId: string, body: UpdateTripBody): Promise<Trip> {
  return prisma.$transaction(async (tx) => {
    await requireTripRole(tx, userId, tripId, 'EDITOR', true);
    const current = await findTripFor(tx, userId, tripId);
    const next = {
      name: body.name ?? current.name,
      startDate: body.startDate ?? current.startDate,
      endDate: body.endDate ?? current.endDate,
      coverImageUrl: body.coverImageUrl === undefined ? current.coverImageUrl : body.coverImageUrl,
    };
    if (next.endDate < next.startDate) {
      // Only one of the dates was sent and it does not fit the stored other one.
      const field = body.endDate !== undefined ? 'endDate' : 'startDate';
      const message = field === 'endDate' ? 'Must be on or after startDate' : 'Must be on or before endDate';
      throw new AppError('Invalid request body', 400, 'VALIDATION_ERROR', [{ field, message }]);
    }
    const lastDay = await lastDayWithStops(tx, tripId);
    if (lastDay > dayCountOf(next.startDate, next.endDate)) {
      throw new AppError(
        `Day ${lastDay} still has stops: move or delete them before shortening the trip`,
        409,
        'CONFLICT',
      );
    }
    await tx.$executeRaw`
      UPDATE trips
      SET name = ${next.name}, start_date = ${next.startDate}::date, end_date = ${next.endDate}::date,
          cover_image_url = ${next.coverImageUrl}, updated_at = now()
      WHERE id = ${tripId}::uuid`;
    return findTripFor(tx, userId, tripId);
  });
}

/**
 * Deletes the trip (owner only) with everything that belongs to it: cities, stops, photos,
 * members, invitations and share links (ON DELETE CASCADE). Cities and favorites stay.
 */
export function deleteTrip(userId: string, tripId: string): Promise<void> {
  return prisma.$transaction(async (tx) => {
    await requireTripRole(tx, userId, tripId, 'OWNER', true);
    await tx.$executeRaw`DELETE FROM trips WHERE id = ${tripId}::uuid`;
  });
}

/**
 * Adds a city at the end of the trip (owner or editor). 409 CONFLICT when it is already there;
 * of two concurrent identical requests exactly one succeeds (row lock on the trip + unique
 * (trip_id, city_id)).
 */
export function addTripDestination(userId: string, tripId: string, citySlug: string): Promise<TripDestination> {
  return prisma.$transaction(async (tx) => {
    await requireTripRole(tx, userId, tripId, 'EDITOR', true);
    const [cityId] = await cityIdsOf(tx, [citySlug]);
    const linkId = await insertLink(tx, tripId, cityId!);
    if (linkId === undefined) throw new AppError('This destination is already in the trip', 409, 'CONFLICT');
    await touchTrip(tx, tripId);
    const rows = await tx.$queryRaw<DestinationLinkRow[]>`
      SELECT ${DESTINATION_COLUMNS}
      FROM trip_destinations d
      JOIN cities c ON c.id = d.city_id
      JOIN countries co ON co.code = c.country_code
      WHERE d.id = ${linkId}::uuid`;
    return toTripDestination(rows[0]!);
  });
}

/**
 * Removes one trip–city link (owner or editor). The link must belong to this trip. Its stops
 * stay in the itinerary, without a city (ON DELETE SET NULL).
 */
export function removeTripDestination(userId: string, tripId: string, destinationId: string): Promise<void> {
  return prisma.$transaction(async (tx) => {
    await requireTripRole(tx, userId, tripId, 'EDITOR', true);
    const deleted = await tx.$executeRaw`
      DELETE FROM trip_destinations WHERE id = ${destinationId}::uuid AND trip_id = ${tripId}::uuid`;
    if (deleted === 0) throw linkNotFound();
    await touchTrip(tx, tripId);
  });
}

/**
 * Puts the trip's cities in the given order (owner or editor). The list must contain every
 * link of the trip exactly once (400 otherwise), so a stale client cannot drop a city.
 */
export function reorderTripDestinations(userId: string, tripId: string, destinationIds: string[]): Promise<Trip> {
  return prisma.$transaction(async (tx) => {
    await requireTripRole(tx, userId, tripId, 'EDITOR', true);
    const rows = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM trip_destinations WHERE trip_id = ${tripId}::uuid`;
    assertSameIds(rows.map((row) => row.id), destinationIds, 'destinationIds');
    await tx.$executeRaw`
      UPDATE trip_destinations AS d SET position = o.ord - 1
      FROM unnest(${destinationIds}::uuid[]) WITH ORDINALITY AS o(id, ord)
      WHERE d.id = o.id AND d.trip_id = ${tripId}::uuid`;
    await touchTrip(tx, tripId);
    return findTripFor(tx, userId, tripId);
  });
}

/** 400 unless `given` is a permutation of `current` (ids compared case-insensitively). */
export function assertSameIds(current: string[], given: string[], field: string): void {
  const have = new Set(current.map((id) => id.toLowerCase()));
  const sent = given.map((id) => id.toLowerCase());
  if (sent.length !== have.size || new Set(sent).size !== sent.length || sent.some((id) => !have.has(id))) {
    throw new AppError('Invalid request body', 400, 'VALIDATION_ERROR', [
      { field, message: 'Must list every current item exactly once' },
    ]);
  }
}

/**
 * A read-only copy of a trip without anything user specific (no role, ids of people or
 * e-mails): for the public share link and the PDF. No access check: callers do it.
 */
export async function readTripSnapshot(db: Db, tripId: string): Promise<SharedTrip> {
  const rows = await db.$queryRaw<
    { name: string; start_date: string; end_date: string; cover_image_url: string | null; owner_name: string }[]
  >`
    SELECT t.name, ${ymd(Prisma.sql`t.start_date`)} AS start_date, ${ymd(Prisma.sql`t.end_date`)} AS end_date,
           t.cover_image_url, u.display_name AS owner_name
    FROM trips t JOIN users u ON u.id = t.user_id
    WHERE t.id = ${tripId}::uuid`;
  const row = rows[0];
  if (row === undefined) throw tripNotFound();
  const destinations = await destinationsOf(db, [tripId]);
  return {
    name: row.name,
    startDate: row.start_date,
    endDate: row.end_date,
    coverImageUrl: row.cover_image_url,
    owner: { displayName: row.owner_name },
    destinations: destinations.get(tripId) ?? [],
    days: await daysOf(db, tripId, row.start_date, row.end_date),
  };
}
