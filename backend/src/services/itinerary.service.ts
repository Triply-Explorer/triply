/**
 * The day-by-day itinerary of a trip (api-contract §7.6). A day is a number: 1 is the start
 * date. Every day between start and end date is returned, with its stops in order. Stops are
 * changed by the owner and editors; every change locks the trip row first, so concurrent edits
 * of the same trip run one after another and positions never collide.
 */
import { randomUUID } from 'node:crypto';
import { prisma } from '../config/database.js';
import { Prisma } from '../generated/prisma/client.js';
import type { StopPhoto, TripDay, TripStop } from '../types/trip.js';
import { AppError } from '../utils/AppError.js';
import type { CreateStopBody, UpdateStopBody } from '../validators/itinerary.validators.js';
import { type Db, requireTripRole, touchTrip } from './tripAccess.js';

/** Days beyond this are not planned day by day (CHECK trip_stops_day_number_range). */
export const MAX_ITINERARY_DAYS = 366;
export const MAX_STOPS_PER_DAY = 30;

const DAY_MS = 86_400_000;

const stopNotFound = () => new AppError('Stop not found', 404, 'RESOURCE_NOT_FOUND');

const iso = (column: Prisma.Sql) =>
  Prisma.sql`to_char(${column} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;

const utc = (ymd: string) => Date.parse(`${ymd}T00:00:00Z`);

/** Number of days of a trip, both dates included (a one-day trip has 1). */
export function dayCountOf(startDate: string, endDate: string): number {
  return Math.round((utc(endDate) - utc(startDate)) / DAY_MS) + 1;
}

/** Days that can hold stops: all days of the trip, at most MAX_ITINERARY_DAYS. */
export function plannableDays(startDate: string, endDate: string): number {
  return Math.min(dayCountOf(startDate, endDate), MAX_ITINERARY_DAYS);
}

/** The calendar date of day `dayNumber` (1 = startDate). */
export function dateOfDay(startDate: string, dayNumber: number): string {
  return new Date(utc(startDate) + (dayNumber - 1) * DAY_MS).toISOString().slice(0, 10);
}

interface StopRow {
  id: string;
  day_number: number;
  position: number;
  name: string;
  note: string | null;
  start_time: string | null;
  address: string | null;
  latitude: number | null;
  longitude: number | null;
  trip_destination_id: string | null;
  created_at: string;
  updated_at: string;
}

interface PhotoRow {
  id: string;
  stop_id: string;
  content_type: string;
  byte_size: number;
  created_at: string;
}

const STOP_COLUMNS = Prisma.sql`
  s.id, s.day_number, s.position, s.name, s.note, s.start_time, s.address, s.latitude, s.longitude,
  s.trip_destination_id, ${iso(Prisma.sql`s.created_at`)} AS created_at, ${iso(Prisma.sql`s.updated_at`)} AS updated_at`;

function toStop(row: StopRow, photos: StopPhoto[]): TripStop {
  return {
    id: row.id,
    dayNumber: row.day_number,
    position: row.position,
    name: row.name,
    note: row.note,
    startTime: row.start_time,
    address: row.address,
    latitude: row.latitude,
    longitude: row.longitude,
    destinationId: row.trip_destination_id,
    photos,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** Photo metadata (never the bytes) of the given stops, oldest first. */
async function photosOf(db: Db, stopIds: string[]): Promise<Map<string, StopPhoto[]>> {
  const byStop = new Map<string, StopPhoto[]>(stopIds.map((id) => [id, []]));
  if (stopIds.length === 0) return byStop;
  const rows = await db.$queryRaw<PhotoRow[]>`
    SELECT p.id, p.stop_id, p.content_type, p.byte_size, ${iso(Prisma.sql`p.created_at`)} AS created_at
    FROM trip_stop_photos p
    WHERE p.stop_id = ANY(${stopIds}::uuid[])
    ORDER BY p.stop_id, p.created_at, p.id`;
  for (const row of rows) {
    byStop.get(row.stop_id)?.push({ id: row.id, contentType: row.content_type, byteSize: row.byte_size, createdAt: row.created_at });
  }
  return byStop;
}

async function stopsWithPhotos(db: Db, rows: StopRow[]): Promise<TripStop[]> {
  const photos = await photosOf(db, rows.map((row) => row.id));
  return rows.map((row) => toStop(row, photos.get(row.id) ?? []));
}

/** Every day of the trip with its stops in order. No access check: callers do it. */
export async function daysOf(db: Db, tripId: string, startDate: string, endDate: string): Promise<TripDay[]> {
  const rows = await db.$queryRaw<StopRow[]>`
    SELECT ${STOP_COLUMNS} FROM trip_stops s
    WHERE s.trip_id = ${tripId}::uuid
    ORDER BY s.day_number, s.position, s.created_at, s.id`;
  const stops = await stopsWithPhotos(db, rows);
  const days: TripDay[] = Array.from({ length: plannableDays(startDate, endDate) }, (_, index) => ({
    dayNumber: index + 1,
    date: dateOfDay(startDate, index + 1),
    stops: [],
  }));
  for (const stop of stops) days[stop.dayNumber - 1]?.stops.push(stop);
  return days;
}

/** The highest day number that has a stop, 0 without stops. */
export async function lastDayWithStops(db: Db, tripId: string): Promise<number> {
  const rows = await db.$queryRaw<{ last: number | null }[]>`
    SELECT max(day_number) AS last FROM trip_stops WHERE trip_id = ${tripId}::uuid`;
  return rows[0]?.last ?? 0;
}

async function tripDates(tx: Db, tripId: string): Promise<{ startDate: string; endDate: string }> {
  const rows = await tx.$queryRaw<{ start_date: string; end_date: string }[]>`
    SELECT to_char(start_date, 'YYYY-MM-DD') AS start_date, to_char(end_date, 'YYYY-MM-DD') AS end_date
    FROM trips WHERE id = ${tripId}::uuid`;
  return { startDate: rows[0]!.start_date, endDate: rows[0]!.end_date };
}

function invalid(field: string, message: string): AppError {
  return new AppError('Invalid request body', 400, 'VALIDATION_ERROR', [{ field, message }]);
}

async function assertDayExists(tx: Db, tripId: string, dayNumber: number): Promise<void> {
  const { startDate, endDate } = await tripDates(tx, tripId);
  const days = plannableDays(startDate, endDate);
  if (dayNumber > days) throw invalid('dayNumber', `Must be a day of the trip (1-${days})`);
}

async function assertDestinationOfTrip(tx: Db, tripId: string, destinationId: string | null | undefined): Promise<void> {
  if (destinationId === null || destinationId === undefined) return;
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM trip_destinations WHERE id = ${destinationId}::uuid AND trip_id = ${tripId}::uuid`;
  if (rows.length === 0) throw invalid('destinationId', 'Must be a city of this trip');
}

/** Next free position at the end of a day; 409 when the day is full. */
async function nextPosition(tx: Db, tripId: string, dayNumber: number): Promise<number> {
  const rows = await tx.$queryRaw<{ n: number; next: number }[]>`
    SELECT count(*)::int AS n, coalesce(max(position) + 1, 0)::int AS next
    FROM trip_stops WHERE trip_id = ${tripId}::uuid AND day_number = ${dayNumber}::int`;
  if (rows[0]!.n >= MAX_STOPS_PER_DAY) {
    throw new AppError(`A day can have at most ${MAX_STOPS_PER_DAY} stops`, 409, 'CONFLICT');
  }
  return rows[0]!.next;
}

/** Renumbers a day's stops 0, 1, 2… in their current order (after a delete or a move). */
async function compactDay(tx: Db, tripId: string, dayNumber: number): Promise<void> {
  await tx.$executeRaw`
    UPDATE trip_stops AS s SET position = r.rn - 1
    FROM (
      SELECT id, row_number() OVER (ORDER BY position, created_at, id) AS rn
      FROM trip_stops WHERE trip_id = ${tripId}::uuid AND day_number = ${dayNumber}::int
    ) AS r
    WHERE s.id = r.id AND s.position <> r.rn - 1`;
}

async function findStop(db: Db, tripId: string, stopId: string): Promise<TripStop> {
  const rows = await db.$queryRaw<StopRow[]>`
    SELECT ${STOP_COLUMNS} FROM trip_stops s WHERE s.id = ${stopId}::uuid AND s.trip_id = ${tripId}::uuid`;
  if (rows.length === 0) throw stopNotFound();
  return (await stopsWithPhotos(db, rows))[0]!;
}

/**
 * Inserts a stop at the end of its day inside the caller's transaction, with the same checks as
 * POST /stops (the day exists, the city belongs to the trip, the day is not full). The caller
 * has already checked the role and holds the trip row lock. Returns the new stop's id.
 */
export async function insertStopTx(tx: Db, tripId: string, body: CreateStopBody): Promise<string> {
  await assertDayExists(tx, tripId, body.dayNumber);
  await assertDestinationOfTrip(tx, tripId, body.destinationId);
  const position = await nextPosition(tx, tripId, body.dayNumber);
  const rows = await tx.$queryRaw<{ id: string }[]>`
    INSERT INTO trip_stops
      (trip_id, trip_destination_id, day_number, position, name, note, start_time, address, latitude, longitude)
    VALUES (
      ${tripId}::uuid, ${body.destinationId ?? null}::uuid, ${body.dayNumber}::int, ${position}::int,
      ${body.name}, ${body.note ?? null}, ${body.startTime ?? null}, ${body.address ?? null},
      ${body.latitude ?? null}::float8, ${body.longitude ?? null}::float8)
    RETURNING id`;
  return rows[0]!.id;
}

/**
 * Adds several stops at the end of their days, in the order given, with the same checks as
 * insertStopTx (day of the trip, city of the trip, at most MAX_STOPS_PER_DAY a day) but in a
 * fixed number of queries whatever the count: a whole AI itinerary stays well inside the
 * transaction time limit on a distant database. Returns the new ids in input order.
 */
export async function insertStopsTx(tx: Db, tripId: string, stops: CreateStopBody[]): Promise<string[]> {
  if (stops.length === 0) return [];
  const { startDate, endDate } = await tripDates(tx, tripId);
  const days = plannableDays(startDate, endDate);
  if (stops.some((stop) => stop.dayNumber > days)) throw invalid('dayNumber', `Must be a day of the trip (1-${days})`);

  const destinationIds = [
    ...new Set(stops.map((stop) => stop.destinationId).filter((id): id is string => typeof id === 'string')),
  ];
  if (destinationIds.length > 0) {
    const rows = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM trip_destinations WHERE trip_id = ${tripId}::uuid AND id = ANY(${destinationIds}::uuid[])`;
    if (rows.length !== destinationIds.length) throw invalid('destinationId', 'Must be a city of this trip');
  }

  const dayNumbers = [...new Set(stops.map((stop) => stop.dayNumber))];
  const used = await tx.$queryRaw<{ day: number; n: number; next: number }[]>`
    SELECT day_number AS day, count(*)::int AS n, coalesce(max(position) + 1, 0)::int AS next
    FROM trip_stops WHERE trip_id = ${tripId}::uuid AND day_number = ANY(${dayNumbers}::int[])
    GROUP BY day_number`;
  const fill = new Map(dayNumbers.map((day) => [day, { n: 0, next: 0 }]));
  for (const row of used) fill.set(row.day, { n: row.n, next: row.next });
  const positions = stops.map((stop) => {
    const day = fill.get(stop.dayNumber)!;
    if (day.n >= MAX_STOPS_PER_DAY) {
      throw new AppError(`A day can have at most ${MAX_STOPS_PER_DAY} stops`, 409, 'CONFLICT');
    }
    day.n += 1;
    day.next += 1;
    return day.next - 1;
  });

  const ids = stops.map(() => randomUUID());
  await tx.$executeRaw`
    INSERT INTO trip_stops
      (id, trip_id, trip_destination_id, day_number, position, name, note, start_time, address, latitude, longitude)
    SELECT s.id, ${tripId}::uuid, s.destination_id, s.day_number, s.position, s.name, s.note, s.start_time,
      s.address, s.latitude, s.longitude
    FROM unnest(
      ${ids}::uuid[], ${stops.map((stop) => stop.destinationId ?? null)}::uuid[],
      ${stops.map((stop) => stop.dayNumber)}::int[], ${positions}::int[],
      ${stops.map((stop) => stop.name)}::text[], ${stops.map((stop) => stop.note ?? null)}::text[],
      ${stops.map((stop) => stop.startTime ?? null)}::text[], ${stops.map((stop) => stop.address ?? null)}::text[],
      ${stops.map((stop) => stop.latitude ?? null)}::float8[], ${stops.map((stop) => stop.longitude ?? null)}::float8[]
    ) AS s(id, destination_id, day_number, position, name, note, start_time, address, latitude, longitude)`;
  return ids;
}

/** Adds a stop at the end of its day (owner or editor). */
export function createStop(userId: string, tripId: string, body: CreateStopBody): Promise<TripStop> {
  return prisma.$transaction(async (tx) => {
    await requireTripRole(tx, userId, tripId, 'EDITOR', true);
    const stopId = await insertStopTx(tx, tripId, body);
    await touchTrip(tx, tripId);
    return findStop(tx, tripId, stopId);
  });
}

/**
 * Changes the fields sent (owner or editor); null clears an optional field. A new dayNumber
 * moves the stop to the end of that day.
 */
export function updateStop(userId: string, tripId: string, stopId: string, body: UpdateStopBody): Promise<TripStop> {
  return prisma.$transaction(async (tx) => {
    await requireTripRole(tx, userId, tripId, 'EDITOR', true);
    const current = await findStop(tx, tripId, stopId);
    await assertDestinationOfTrip(tx, tripId, body.destinationId);
    const pick = <K extends keyof UpdateStopBody & keyof TripStop>(key: K) =>
      body[key] === undefined ? current[key] : body[key];
    const latitude = pick('latitude');
    const longitude = pick('longitude');
    if ((latitude === null) !== (longitude === null)) {
      throw invalid('longitude', 'Send latitude and longitude together');
    }
    let { dayNumber, position } = current;
    if (body.dayNumber !== undefined && body.dayNumber !== current.dayNumber) {
      await assertDayExists(tx, tripId, body.dayNumber);
      dayNumber = body.dayNumber;
      position = await nextPosition(tx, tripId, dayNumber);
    }
    await tx.$executeRaw`
      UPDATE trip_stops SET
        day_number = ${dayNumber}::int, position = ${position}::int, name = ${pick('name')},
        note = ${pick('note')}, start_time = ${pick('startTime')}, address = ${pick('address')},
        latitude = ${latitude}::float8, longitude = ${longitude}::float8,
        trip_destination_id = ${pick('destinationId')}::uuid, updated_at = now()
      WHERE id = ${stopId}::uuid`;
    if (dayNumber !== current.dayNumber) await compactDay(tx, tripId, current.dayNumber);
    await touchTrip(tx, tripId);
    return findStop(tx, tripId, stopId);
  });
}

/** Deletes a stop and its photos (owner or editor); the day's other stops close the gap. */
export function deleteStop(userId: string, tripId: string, stopId: string): Promise<void> {
  return prisma.$transaction(async (tx) => {
    await requireTripRole(tx, userId, tripId, 'EDITOR', true);
    const rows = await tx.$queryRaw<{ day_number: number }[]>`
      DELETE FROM trip_stops WHERE id = ${stopId}::uuid AND trip_id = ${tripId}::uuid RETURNING day_number`;
    if (rows.length === 0) throw stopNotFound();
    await compactDay(tx, tripId, rows[0]!.day_number);
    await touchTrip(tx, tripId);
  });
}

/**
 * Puts one day's stops in the given order (owner or editor). The list must contain every stop
 * of that day exactly once (400 otherwise). Returns the day.
 */
export function reorderDay(userId: string, tripId: string, dayNumber: number, stopIds: string[]): Promise<TripDay> {
  return prisma.$transaction(async (tx) => {
    await requireTripRole(tx, userId, tripId, 'EDITOR', true);
    await assertDayExists(tx, tripId, dayNumber);
    const rows = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM trip_stops WHERE trip_id = ${tripId}::uuid AND day_number = ${dayNumber}::int`;
    const have = new Set(rows.map((row) => row.id));
    const sent = stopIds.map((id) => id.toLowerCase());
    if (sent.length !== have.size || new Set(sent).size !== sent.length || sent.some((id) => !have.has(id))) {
      throw invalid('stopIds', 'Must list every stop of the day exactly once');
    }
    await tx.$executeRaw`
      UPDATE trip_stops AS s SET position = o.ord - 1, updated_at = now()
      FROM unnest(${sent}::uuid[]) WITH ORDINALITY AS o(id, ord)
      WHERE s.id = o.id AND s.trip_id = ${tripId}::uuid`;
    await touchTrip(tx, tripId);
    const { startDate } = await tripDates(tx, tripId);
    const stopRows = await tx.$queryRaw<StopRow[]>`
      SELECT ${STOP_COLUMNS} FROM trip_stops s
      WHERE s.trip_id = ${tripId}::uuid AND s.day_number = ${dayNumber}::int
      ORDER BY s.position, s.created_at, s.id`;
    return { dayNumber, date: dateOfDay(startDate, dayNumber), stops: await stopsWithPhotos(tx, stopRows) };
  });
}
