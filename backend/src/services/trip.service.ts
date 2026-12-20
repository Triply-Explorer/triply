/**
 * Trips and their destinations (api-contract §7.3). Every query is scoped to the signed-in
 * user: a trip they do not travel on answers exactly like a trip that does not exist (404).
 *
 * Access (api-contract §7.6): trips.user_id is the owner; other travellers are rows of
 * trip_members with role EDITOR or VIEWER. Owner and editors change the trip and its cities,
 * viewers only read it (403 FORBIDDEN), and only the owner deletes it.
 *
 * Dates and instants are formatted by PostgreSQL (to_char), so the API output never depends
 * on the database session time zone or on how the driver parses DATE values.
 */
import { prisma } from '../config/database.js';
import { Prisma } from '../generated/prisma/client.js';
import type { Trip, TripDestination, TripRole } from '../types/trip.js';
import { AppError } from '../utils/AppError.js';
import { continentLabel } from '../utils/continent.js';
import type { CreateTripBody, UpdateTripBody } from '../validators/trip.validators.js';

/** prisma itself or the client of an interactive transaction. */
type Db = Prisma.TransactionClient | typeof prisma;

export interface TripPage {
  items: Trip[];
  total: number;
}

const tripNotFound = () => new AppError('Trip not found', 404, 'RESOURCE_NOT_FOUND');
const destinationNotFound = () => new AppError('Destination not found', 404, 'DESTINATION_NOT_FOUND');
const linkNotFound = () => new AppError('Trip destination not found', 404, 'RESOURCE_NOT_FOUND');
const forbidden = () => new AppError('Your role on this trip does not allow this', 403, 'FORBIDDEN');

/** Roles that may change a trip's details and cities. */
export const EDIT_ROLES: readonly TripRole[] = ['owner', 'editor'];
export const OWNER_ONLY: readonly TripRole[] = ['owner'];
export const ANY_ROLE: readonly TripRole[] = ['owner', 'editor', 'viewer'];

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
  created_at: string;
  updated_at: string;
  role: TripRole;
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

const TRIP_COLUMNS = Prisma.sql`
  t.id, t.name, ${ymd(Prisma.sql`t.start_date`)} AS start_date, ${ymd(Prisma.sql`t.end_date`)} AS end_date,
  t.cover_image_url, ${iso(Prisma.sql`t.created_at`)} AS created_at, ${iso(Prisma.sql`t.updated_at`)} AS updated_at`;

/**
 * The user's membership of trip t (alias m) and their role on it: owner when they are
 * trips.user_id, otherwise their trip_members role, null when they do not travel on it.
 */
const memberJoin = (userId: string) =>
  Prisma.sql`LEFT JOIN trip_members m ON m.trip_id = t.id AND m.user_id = ${userId}::uuid`;
const roleOf = (userId: string) =>
  Prisma.sql`CASE WHEN t.user_id = ${userId}::uuid THEN 'owner' ELSE lower(m.role::text) END`;
const canSee = (userId: string) => Prisma.sql`(t.user_id = ${userId}::uuid OR m.user_id IS NOT NULL)`;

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
    destinations,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    role: row.role,
  };
}

/** Destinations of several trips in one query, in the order they were added. */
async function destinationsOf(db: Db, tripIds: string[]): Promise<Map<string, TripDestination[]>> {
  const byTrip = new Map<string, TripDestination[]>(tripIds.map((id) => [id, []]));
  if (tripIds.length === 0) return byTrip;
  const rows = await db.$queryRaw<DestinationLinkRow[]>`
    SELECT ${DESTINATION_COLUMNS}
    FROM trip_destinations d
    JOIN cities c ON c.id = d.city_id
    JOIN countries co ON co.code = c.country_code
    WHERE d.trip_id IN (${Prisma.join(tripIds.map((id) => Prisma.sql`${id}::uuid`))})
    ORDER BY d.trip_id, d.created_at, d.id`;
  for (const row of rows) byTrip.get(row.trip_id)?.push(toTripDestination(row));
  return byTrip;
}

/** A trip the user travels on, with their role. 404 when it does not exist or they are not on it. */
export async function findTrip(db: Db, userId: string, tripId: string): Promise<Trip> {
  const rows = await db.$queryRaw<TripRow[]>`
    SELECT ${TRIP_COLUMNS}, ${roleOf(userId)} AS role
    FROM trips t ${memberJoin(userId)}
    WHERE t.id = ${tripId}::uuid AND ${canSee(userId)}`;
  const row = rows[0];
  if (row === undefined) throw tripNotFound();
  const destinations = await destinationsOf(db, [row.id]);
  return toTrip(row, destinations.get(row.id) ?? []);
}

/**
 * The user's role on a trip, checked against the roles allowed: 404 when they do not travel
 * on it (nothing is revealed), 403 FORBIDDEN when their role is not enough. With `lock` the
 * trip row stays locked until the transaction ends, so concurrent changes to the same trip
 * (and to its travellers) run one after another.
 */
export async function authorizeTrip(
  db: Db,
  userId: string,
  tripId: string,
  allowed: readonly TripRole[],
  lock = false,
): Promise<TripRole> {
  const rows = await db.$queryRaw<{ role: TripRole | null }[]>`
    SELECT ${roleOf(userId)} AS role
    FROM trips t ${memberJoin(userId)}
    WHERE t.id = ${tripId}::uuid
    ${lock ? Prisma.sql`FOR UPDATE OF t` : Prisma.empty}`;
  const role = rows[0]?.role ?? null;
  if (role === null) throw tripNotFound();
  if (!allowed.includes(role)) throw forbidden();
  return role;
}

const touchTrip = (tx: Prisma.TransactionClient, tripId: string) =>
  tx.$executeRaw`UPDATE trips SET updated_at = now() WHERE id = ${tripId}::uuid`;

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
 * Inserts one trip–city link. clock_timestamp() (not the transaction's now()) gives every
 * link of a multi-city create its own time, so the creation order is kept.
 * Returns undefined when the city is already in the trip.
 */
async function insertLink(tx: Prisma.TransactionClient, tripId: string, cityId: string): Promise<string | undefined> {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    INSERT INTO trip_destinations (trip_id, city_id, created_at)
    VALUES (${tripId}::uuid, ${cityId}::uuid, clock_timestamp())
    ON CONFLICT (trip_id, city_id) DO NOTHING
    RETURNING id`;
  return rows[0]?.id;
}

/**
 * The trips the user travels on (their own and shared with them) by start date, then id
 * (oldest first), with their destinations and the user's role on each.
 */
export async function listTrips(userId: string, page: number, limit: number): Promise<TripPage> {
  const offset = (page - 1) * limit;
  const [rows, counts] = await Promise.all([
    prisma.$queryRaw<TripRow[]>`
      SELECT ${TRIP_COLUMNS}, ${roleOf(userId)} AS role
      FROM trips t ${memberJoin(userId)}
      WHERE ${canSee(userId)}
      ORDER BY t.start_date, t.id
      LIMIT ${limit}::int OFFSET ${offset}::int`,
    prisma.$queryRaw<{ total: number }[]>`
      SELECT count(*)::int AS total FROM trips t ${memberJoin(userId)} WHERE ${canSee(userId)}`,
  ]);
  const destinations = await destinationsOf(prisma, rows.map((row) => row.id));
  return {
    items: rows.map((row) => toTrip(row, destinations.get(row.id) ?? [])),
    total: counts[0]?.total ?? 0,
  };
}

export function getTrip(userId: string, tripId: string): Promise<Trip> {
  return findTrip(prisma, userId, tripId);
}

/**
 * Creates the trip, its owner membership and its destinations in one transaction: an unknown
 * city leaves nothing behind.
 */
export function createTrip(userId: string, body: CreateTripBody): Promise<Trip> {
  return prisma.$transaction(async (tx) => {
    const cityIds = await cityIdsOf(tx, body.cityIds);
    const inserted = await tx.$queryRaw<{ id: string }[]>`
      INSERT INTO trips (user_id, name, start_date, end_date, cover_image_url)
      VALUES (${userId}::uuid, ${body.name}, ${body.startDate}::date, ${body.endDate}::date, ${body.coverImageUrl})
      RETURNING id`;
    const tripId = inserted[0]!.id;
    await tx.$executeRaw`
      INSERT INTO trip_members (trip_id, user_id, role) VALUES (${tripId}::uuid, ${userId}::uuid, 'OWNER')`;
    for (const cityId of cityIds) {
      await insertLink(tx, tripId, cityId);
    }
    return findTrip(tx, userId, tripId);
  });
}

/**
 * Changes name, dates and cover only; the destinations stay. Fields not sent keep their values.
 * Owner and editors only.
 */
export function updateTrip(userId: string, tripId: string, body: UpdateTripBody): Promise<Trip> {
  return prisma.$transaction(async (tx) => {
    await authorizeTrip(tx, userId, tripId, EDIT_ROLES, true);
    const current = await findTrip(tx, userId, tripId);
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
    await tx.$executeRaw`
      UPDATE trips
      SET name = ${next.name}, start_date = ${next.startDate}::date, end_date = ${next.endDate}::date,
          cover_image_url = ${next.coverImageUrl}, updated_at = now()
      WHERE id = ${tripId}::uuid`;
    return findTrip(tx, userId, tripId);
  });
}

/**
 * Deletes the trip with its trip–city links, travellers and invites (ON DELETE CASCADE).
 * Cities and favorites stay. Owner only: editors and viewers get 403.
 */
export function deleteTrip(userId: string, tripId: string): Promise<void> {
  return prisma.$transaction(async (tx) => {
    await authorizeTrip(tx, userId, tripId, OWNER_ONLY, true);
    await tx.$executeRaw`DELETE FROM trips WHERE id = ${tripId}::uuid AND user_id = ${userId}::uuid`;
  });
}

/**
 * Adds a city to the trip (owner and editors). 409 CONFLICT when it is already there; of two concurrent
 * identical requests exactly one succeeds (row lock on the trip + unique (trip_id, city_id)).
 */
export function addTripDestination(userId: string, tripId: string, citySlug: string): Promise<TripDestination> {
  return prisma.$transaction(async (tx) => {
    await authorizeTrip(tx, userId, tripId, EDIT_ROLES, true);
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

/** Removes one trip–city link (owner and editors). The link must belong to this trip. */
export function removeTripDestination(userId: string, tripId: string, destinationId: string): Promise<void> {
  return prisma.$transaction(async (tx) => {
    await authorizeTrip(tx, userId, tripId, EDIT_ROLES, true);
    const deleted = await tx.$executeRaw`
      DELETE FROM trip_destinations WHERE id = ${destinationId}::uuid AND trip_id = ${tripId}::uuid`;
    if (deleted === 0) throw linkNotFound();
    await touchTrip(tx, tripId);
  });
}
