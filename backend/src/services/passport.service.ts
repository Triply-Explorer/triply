/**
 * The digital passport (api-contract §7.5): one stamp per visited country, plus statistics
 * for the scratch map. Always scoped to the signed-in user.
 */
import { prisma } from '../config/database.js';
import { Prisma } from '../generated/prisma/client.js';
import type { Passport, PassportStamp } from '../types/passport.js';
import { AppError } from '../utils/AppError.js';
import { continentLabel } from '../utils/continent.js';
import { flagEmoji } from '../utils/flagEmoji.js';

interface StampRow {
  country_code: string;
  country_name: string;
  continent: string | null;
  first_visited_on: string | null;
  source: 'MANUAL' | 'TRIP';
  trip_id: string | null;
  stamped_at: string;
}

const countryNotFound = () => new AppError('Country not found', 404, 'COUNTRY_NOT_FOUND');

function toStamp(row: StampRow): PassportStamp {
  return {
    countryCode: row.country_code,
    country: row.country_name,
    flagEmoji: flagEmoji(row.country_code),
    continent: row.continent === null ? null : continentLabel(row.continent),
    firstVisitedOn: row.first_visited_on,
    source: row.source,
    tripId: row.trip_id,
    stampedAt: row.stamped_at,
  };
}

export async function getPassport(userId: string): Promise<Passport> {
  // Stamps the user added, then (api-contract §7.5) one stamp per country of a finished trip
  // the user owns or travels on, for countries not stamped by hand: dated from that country's
  // first finished trip, "stamped" the day after it ended. Read-only: nothing is written.
  const [rows, totals] = await Promise.all([
    prisma.$queryRaw<StampRow[]>`
      SELECT * FROM (
        SELECT v.country_code, co.name AS country_name, co.continent::text AS continent,
               to_char(v.first_visited_on, 'YYYY-MM-DD') AS first_visited_on, v.source::text AS source,
               v.trip_id, to_char(v.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS stamped_at
        FROM country_visits v
        JOIN countries co ON co.code = v.country_code
        WHERE v.user_id = ${userId}::uuid
        UNION ALL
        (SELECT DISTINCT ON (c.country_code)
               c.country_code, co.name, co.continent::text,
               to_char(t.start_date, 'YYYY-MM-DD'), 'TRIP',
               t.id, to_char(t.end_date + 1, 'YYYY-MM-DD"T"00:00:00.000"Z"')
        FROM trips t
        JOIN trip_destinations d ON d.trip_id = t.id
        JOIN cities c ON c.id = d.city_id
        JOIN countries co ON co.code = c.country_code
        WHERE t.end_date < CURRENT_DATE
          AND (t.user_id = ${userId}::uuid
               OR EXISTS (SELECT 1 FROM trip_members m WHERE m.trip_id = t.id AND m.user_id = ${userId}::uuid))
          AND NOT EXISTS (SELECT 1 FROM country_visits v
                          WHERE v.user_id = ${userId}::uuid AND v.country_code = c.country_code)
        ORDER BY c.country_code, t.start_date, t.id)
      ) stamps
      ORDER BY stamped_at, country_code`,
    prisma.$queryRaw<{ total: number }[]>`SELECT count(*)::int AS total FROM countries`,
  ]);
  const stamps = rows.map(toStamp);
  const totalCountries = totals[0]?.total ?? 0;
  const continentsVisited = [...new Set(stamps.flatMap((stamp) => (stamp.continent === null ? [] : [stamp.continent])))].sort();
  return {
    stamps,
    stats: {
      countries: stamps.length,
      totalCountries,
      percentOfWorld: totalCountries === 0 ? 0 : Math.round((stamps.length / totalCountries) * 1000) / 10,
      continents: continentsVisited.length,
      continentsVisited,
    },
  };
}

/**
 * Stamps a country (idempotent). `created` is false when it was already stamped; the date
 * is changed only when `firstVisitedOn` is sent (null clears it).
 */
export async function stampCountry(
  userId: string,
  countryCode: string,
  firstVisitedOn: string | null | undefined,
): Promise<{ created: boolean }> {
  const exists = await prisma.$queryRaw<{ code: string }[]>`SELECT code FROM countries WHERE code = ${countryCode}`;
  if (exists.length === 0) throw countryNotFound();

  const date = firstVisitedOn === undefined || firstVisitedOn === null ? null : firstVisitedOn;
  const updateDate =
    firstVisitedOn === undefined
      ? Prisma.sql`country_visits.first_visited_on`
      : Prisma.sql`EXCLUDED.first_visited_on`;
  const rows = await prisma.$queryRaw<{ inserted: boolean }[]>`
    INSERT INTO country_visits (user_id, country_code, first_visited_on)
    VALUES (${userId}::uuid, ${countryCode}, ${date}::date)
    ON CONFLICT (user_id, country_code) DO UPDATE SET first_visited_on = ${updateDate}
    RETURNING (xmax = 0) AS inserted`;
  return { created: rows[0]?.inserted ?? false };
}

/** Removes a stamp (idempotent: removing one that is not there succeeds too). */
export async function removeStamp(userId: string, countryCode: string): Promise<void> {
  const exists = await prisma.$queryRaw<{ code: string }[]>`SELECT code FROM countries WHERE code = ${countryCode}`;
  if (exists.length === 0) throw countryNotFound();
  await prisma.$executeRaw`DELETE FROM country_visits WHERE user_id = ${userId}::uuid AND country_code = ${countryCode}`;
}
