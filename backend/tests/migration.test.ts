import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { MAX_SLUG_LENGTH } from '../src/utils/slug.js';

// Static review of the prepared migration file. Nothing is executed against a database.
const migrationsDir = fileURLToPath(new URL('../prisma/migrations/', import.meta.url));
const initDir = readdirSync(migrationsDir).find((entry) => entry.endsWith('_init_destination_catalog'));
const sql = initDir ? readFileSync(`${migrationsDir}${initDir}/migration.sql`, 'utf8') : '';
const statements = sql
  .split('\n')
  .filter((line) => !line.trimStart().startsWith('--'))
  .join('\n');

describe('initial destination catalog migration', () => {
  it('exists', () => {
    expect(initDir).toBeDefined();
    expect(statements.length).toBeGreaterThan(0);
  });

  it('contains no destructive statements', () => {
    // "ON DELETE RESTRICT" in a foreign key is allowed; a DELETE FROM statement is not.
    expect(statements).not.toMatch(/\b(DROP|TRUNCATE|RENAME|GRANT|REVOKE)\b/i);
    expect(statements).not.toMatch(/\bDELETE\s+FROM\b/i);
    expect(statements).not.toMatch(/\bUPDATE\s+"?\w+"?\s+SET\b/i);
    expect(statements).not.toMatch(/ALTER\s+(TYPE|SCHEMA|EXTENSION|DATABASE|ROLE)/i);
  });

  it('runs in one explicit transaction (prisma migrate deploy does not roll back by itself)', () => {
    const lines = statements
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.length > 0);
    expect(lines[0]).toBe('BEGIN;');
    expect(lines.at(-1)).toBe('COMMIT;');
    expect(statements.match(/^\s*(BEGIN|COMMIT|ROLLBACK|START TRANSACTION)\b/gim)).toHaveLength(2);
  });

  it('only alters tables it creates', () => {
    const created = new Set([...statements.matchAll(/CREATE TABLE "(\w+)"/g)].map((m) => m[1]));
    const altered = new Set([...statements.matchAll(/ALTER TABLE "(\w+)"/g)].map((m) => m[1]));
    expect([...created].sort()).toEqual(['cities', 'countries']);
    for (const table of altered) expect(created.has(table)).toBe(true);
  });

  it('does not create schemas or extensions (no PostGIS yet)', () => {
    expect(statements).not.toMatch(/CREATE\s+(SCHEMA|EXTENSION)/i);
    expect(statements).not.toMatch(/postgis|geography|geometry/i);
  });

  it('protects countries that still contain cities', () => {
    expect(statements).toMatch(
      /FOREIGN KEY \("country_code"\) REFERENCES "countries"\("code"\) ON DELETE RESTRICT ON UPDATE CASCADE/,
    );
  });

  it.each([
    'countries_code_format',
    'countries_iso3_format',
    'countries_name_not_blank',
    'countries_search_name_not_blank',
    'cities_slug_format',
    'cities_geonames_id_positive',
    'cities_wikidata_id_format',
    'cities_name_not_blank',
    'cities_local_name_not_blank',
    'cities_admin_region_not_blank',
    'cities_search_name_not_blank',
    'cities_timezone_not_blank',
    'cities_description_not_blank',
    'cities_latitude_range',
    'cities_longitude_range',
  ])('defines CHECK constraint %s', (name) => {
    expect(statements).toMatch(new RegExp(`ADD CONSTRAINT "${name}"\\s+CHECK`));
  });

  it('uses the same slug length limit as the application', () => {
    expect(statements).toContain(`char_length("slug") <= ${MAX_SLUG_LENGTH}`);
  });

  it('keeps city names non-unique and slugs unique', () => {
    expect(statements).toContain('CREATE UNIQUE INDEX "cities_slug_key"');
    expect(statements).not.toMatch(/UNIQUE INDEX "\w+" ON "cities"\("name"\)/);
  });
});

describe('expanded destination catalog migration (additive)', () => {
  const dir = readdirSync(migrationsDir).find((entry) => entry.endsWith('_expand_destination_catalog'));
  const body = dir
    ? readFileSync(`${migrationsDir}${dir}/migration.sql`, 'utf8')
        .split('\n')
        .filter((line) => !line.trimStart().startsWith('--'))
        .join('\n')
    : '';

  it('exists and runs after the initial migration in one transaction', () => {
    expect(dir).toBeDefined();
    expect(dir! > initDir!).toBe(true);
    expect(body.match(/^\s*(BEGIN|COMMIT|ROLLBACK|START TRANSACTION)\b/gim)?.map((m) => m.trim())).toEqual(['BEGIN', 'COMMIT']);
  });

  it('only adds columns, indexes and CHECK constraints', () => {
    expect(body).not.toMatch(/\b(DROP|TRUNCATE|RENAME|GRANT|REVOKE|CREATE TABLE)\b/i);
    expect(body).not.toMatch(/\bDELETE\s+FROM\b|\bUPDATE\s+"?\w+"?\s+SET\b/i);
    expect(body).not.toMatch(/ALTER\s+COLUMN|SET\s+NOT\s+NULL/i);
    const alters = [...body.matchAll(/ALTER TABLE "\w+" ADD (\w+)/g)].map((m) => m[1]);
    expect(new Set(alters)).toEqual(new Set(['COLUMN', 'CONSTRAINT']));
    // New NOT NULL columns must have a constant default, or existing rows would fail.
    for (const column of body.matchAll(/ADD COLUMN\s+"\w+" [^,;]*NOT NULL[^,;]*/g)) {
      expect(column[0]).toMatch(/DEFAULT (false|true)/);
    }
  });

  it.each([
    'countries_capital_not_blank',
    'countries_currency_code_format',
    'countries_currency_name_not_blank',
    'countries_languages_valid',
    'cities_population_positive',
  ])('defines CHECK constraint %s', (name) => {
    expect(body).toMatch(new RegExp(`ADD CONSTRAINT "${name}"\\s+CHECK`));
  });
});

describe('authentication, profiles and favorites migration (additive)', () => {
  const dirs = readdirSync(migrationsDir).filter((entry) => /^\d{14}_/.test(entry)).sort();
  const dir = dirs.find((entry) => entry.endsWith('_auth_profiles_favorites'));
  const body = dir
    ? readFileSync(`${migrationsDir}${dir}/migration.sql`, 'utf8')
        .split('\n')
        .filter((line) => !line.trimStart().startsWith('--'))
        .join('\n')
    : '';

  it('comes after the catalog migrations and runs in one transaction', () => {
    expect(dir).toBeDefined();
    expect(dirs.indexOf(dir!)).toBe(dirs.findIndex((entry) => entry.endsWith('_expand_destination_catalog')) + 1);
    // The PL/pgSQL block has its own BEGIN/END; only top-level statements count.
    const topLevel = body.replace(/DO \$\$[\s\S]*?\$\$;/g, '');
    expect(topLevel.match(/^\s*(BEGIN|COMMIT|ROLLBACK|START TRANSACTION)\b/gim)?.map((m) => m.trim())).toEqual(['BEGIN', 'COMMIT']);
  });

  it('creates only the three new tables and never changes catalog tables', () => {
    expect([...body.matchAll(/CREATE TABLE "(\w+)"/g)].map((m) => m[1])).toEqual(['users', 'refresh_tokens', 'favorites']);
    expect(body).not.toMatch(/\b(DROP|TRUNCATE|RENAME|GRANT)\b/i);
    expect(body).not.toMatch(/\bDELETE\s+FROM\b|\bUPDATE\s+"?\w+"?\s+SET\b|ALTER\s+COLUMN/i);
    const altered = new Set([...body.matchAll(/ALTER TABLE "(\w+)"/g)].map((m) => m[1]));
    expect(altered).toEqual(new Set(['users', 'refresh_tokens', 'favorites']));
  });

  it('keeps the Supabase Data API roles away from the new tables', () => {
    for (const table of ['users', 'refresh_tokens', 'favorites']) {
      expect(body).toMatch(new RegExp(`ALTER TABLE "${table}" ENABLE ROW LEVEL SECURITY;`));
    }
    expect(body).toMatch(/ARRAY\['anon', 'authenticated'\]/);
    expect(body).toMatch(/REVOKE ALL ON TABLE "users", "refresh_tokens", "favorites" FROM %I/);
    expect(body).not.toMatch(/CREATE POLICY/i);
  });

  it.each([
    'users_email_normalized',
    'users_password_hash_argon2id',
    'users_display_name_valid',
    'users_avatar_url_https',
    'users_bio_length',
    'users_preferred_currency_format',
    'users_token_version_non_negative',
    'refresh_tokens_token_hash_format',
    'refresh_tokens_expires_after_creation',
    'refresh_tokens_not_self_replaced',
    'favorites_exactly_one_target',
  ])('defines CHECK constraint %s', (name) => {
    expect(body).toMatch(new RegExp(`ADD CONSTRAINT "${name}"\\s+CHECK`));
  });

  it('makes favorites unique per user and target and cascades with the user', () => {
    expect(body).toMatch(/UNIQUE INDEX "favorites_user_id_city_id_key" ON "favorites"\("user_id", "city_id"\)/);
    expect(body).toMatch(/"favorites_user_id_fkey" FOREIGN KEY \("user_id"\) REFERENCES "users"\("id"\) ON DELETE CASCADE/);
    expect(body).toMatch(/"refresh_tokens_user_id_fkey" FOREIGN KEY \("user_id"\) REFERENCES "users"\("id"\) ON DELETE CASCADE/);
    expect(body).toMatch(/UNIQUE INDEX "users_email_key"/);
    expect(body).toMatch(/UNIQUE INDEX "refresh_tokens_token_hash_key"/);
  });
});

describe('trips migration (additive)', () => {
  const dirs = readdirSync(migrationsDir).filter((entry) => /^\d{14}_/.test(entry)).sort();
  const dir = dirs.find((entry) => entry.endsWith('_trips'));
  const body = dir
    ? readFileSync(`${migrationsDir}${dir}/migration.sql`, 'utf8')
        .split('\n')
        .filter((line) => !line.trimStart().startsWith('--'))
        .join('\n')
    : '';

  it('comes right after the auth migration and runs in one transaction', () => {
    expect(dir).toBeDefined();
    expect(dirs.indexOf(dir!)).toBe(dirs.findIndex((entry) => entry.endsWith('_auth_profiles_favorites')) + 1);
    const topLevel = body.replace(/DO \$\$[\s\S]*?\$\$;/g, '');
    expect(topLevel.match(/^\s*(BEGIN|COMMIT|ROLLBACK|START TRANSACTION)\b/gim)?.map((m) => m.trim())).toEqual(['BEGIN', 'COMMIT']);
  });

  it('creates only the two new tables and never changes existing ones', () => {
    expect([...body.matchAll(/CREATE TABLE "(\w+)"/g)].map((m) => m[1])).toEqual(['trips', 'trip_destinations']);
    expect(body).not.toMatch(/\b(DROP|TRUNCATE|RENAME|GRANT)\b/i);
    expect(body).not.toMatch(/\bDELETE\s+FROM\b|\bUPDATE\s+"?\w+"?\s+SET\b|ALTER\s+COLUMN/i);
    const altered = new Set([...body.matchAll(/ALTER TABLE "(\w+)"/g)].map((m) => m[1]));
    expect(altered).toEqual(new Set(['trips', 'trip_destinations']));
  });

  it('keeps the Supabase Data API roles away from the new tables', () => {
    for (const table of ['trips', 'trip_destinations']) {
      expect(body).toMatch(new RegExp(`ALTER TABLE "${table}" ENABLE ROW LEVEL SECURITY;`));
    }
    expect(body).toMatch(/REVOKE ALL ON TABLE "trips", "trip_destinations" FROM %I/);
    expect(body).not.toMatch(/CREATE POLICY/i);
  });

  it.each(['trips_name_valid', 'trips_date_range', 'trips_cover_image_url_https'])('defines CHECK constraint %s', (name) => {
    expect(body).toMatch(new RegExp(`ADD CONSTRAINT "${name}"\\s+CHECK`));
  });

  it('allows one-day trips and limits names to 120 characters', () => {
    expect(body).toContain('CHECK ("end_date" >= "start_date")');
    expect(body).toContain('char_length("name") BETWEEN 1 AND 120');
  });

  it('cascades from the user and the trip, protects cities, and keeps each city once per trip', () => {
    expect(body).toMatch(/"trips_user_id_fkey" FOREIGN KEY \("user_id"\) REFERENCES "users"\("id"\) ON DELETE CASCADE/);
    expect(body).toMatch(/"trip_destinations_trip_id_fkey" FOREIGN KEY \("trip_id"\) REFERENCES "trips"\("id"\) ON DELETE CASCADE/);
    expect(body).toMatch(/"trip_destinations_city_id_fkey" FOREIGN KEY \("city_id"\) REFERENCES "cities"\("id"\) ON DELETE RESTRICT/);
    expect(body).toMatch(/UNIQUE INDEX "trip_destinations_trip_id_city_id_key" ON "trip_destinations"\("trip_id", "city_id"\)/);
    expect(body).toMatch(/INDEX "trips_user_id_start_date_id_idx" ON "trips"\("user_id", "start_date", "id"\)/);
  });
});

describe('local foods and passport migration (additive)', () => {
  const dirs = readdirSync(migrationsDir).filter((entry) => /^\d{14}_/.test(entry)).sort();
  const dir = dirs.find((entry) => entry.endsWith('_local_foods_passport'));
  const body = dir
    ? readFileSync(`${migrationsDir}${dir}/migration.sql`, 'utf8')
        .split('\n')
        .filter((line) => !line.trimStart().startsWith('--'))
        .join('\n')
    : '';

  it('comes right after the trips migration and runs in one transaction', () => {
    expect(dir).toBeDefined();
    expect(dirs[dirs.indexOf(dir!) - 1]).toMatch(/_trips$/);
    const topLevel = body.replace(/DO \$\$[\s\S]*?\$\$;/g, '');
    expect(topLevel.match(/^\s*(BEGIN|COMMIT|ROLLBACK|START TRANSACTION)\b/gim)?.map((m) => m.trim())).toEqual(['BEGIN', 'COMMIT']);
  });

  it('creates only the enum and the two new tables and never changes existing ones', () => {
    expect([...body.matchAll(/CREATE TABLE "(\w+)"/g)].map((m) => m[1])).toEqual(['local_foods', 'country_visits']);
    expect([...body.matchAll(/CREATE TYPE "(\w+)"/g)].map((m) => m[1])).toEqual(['visit_source']);
    expect(body).not.toMatch(/\b(DROP|TRUNCATE|RENAME|GRANT)\b/i);
    expect(body).not.toMatch(/\bDELETE\s+FROM\b|\bUPDATE\s+"?\w+"?\s+SET\b|ALTER\s+COLUMN/i);
    const altered = new Set([...body.matchAll(/ALTER TABLE "(\w+)"/g)].map((m) => m[1]));
    expect(altered).toEqual(new Set(['local_foods', 'country_visits']));
  });

  it('keeps the Supabase Data API roles away from the new tables', () => {
    for (const table of ['local_foods', 'country_visits']) {
      expect(body).toMatch(new RegExp(`ALTER TABLE "${table}" ENABLE ROW LEVEL SECURITY;`));
    }
    expect(body).toMatch(/REVOKE ALL ON TABLE "local_foods", "country_visits" FROM %I/);
  });

  it.each([
    'local_foods_name_not_blank',
    'local_foods_description_not_blank',
    'local_foods_source_url_https',
    'local_foods_image_url_https',
    'country_visits_trip_matches_source',
    'country_visits_first_visited_on_range',
  ])('defines CHECK constraint %s', (name) => {
    expect(body).toMatch(new RegExp(`ADD CONSTRAINT "${name}"\\s+CHECK`));
  });

  it('makes one stamp per user and country and one dish name per country', () => {
    expect(body).toContain('CONSTRAINT "country_visits_pkey" PRIMARY KEY ("user_id","country_code")');
    expect(body).toMatch(/UNIQUE INDEX "local_foods_country_code_name_key" ON "local_foods"\("country_code", "name"\)/);
    expect(body).toMatch(/"country_visits_user_id_fkey" FOREIGN KEY \("user_id"\) REFERENCES "users"\("id"\) ON DELETE CASCADE/);
    expect(body).toMatch(/"country_visits_country_code_fkey" FOREIGN KEY \("country_code"\) REFERENCES "countries"\("code"\) ON DELETE RESTRICT/);
    expect(body).toMatch(/"country_visits_trip_id_fkey" FOREIGN KEY \("trip_id"\) REFERENCES "trips"\("id"\) ON DELETE SET NULL/);
  });
});

describe('itinerary and collaboration migration (additive)', () => {
  const dirs = readdirSync(migrationsDir).filter((entry) => /^\d{14}_/.test(entry)).sort();
  const dir = dirs.find((entry) => entry.endsWith('_itinerary_collaboration'));
  const body = dir
    ? readFileSync(`${migrationsDir}${dir}/migration.sql`, 'utf8')
        .split('\n')
        .filter((line) => !line.trimStart().startsWith('--'))
        .join('\n')
    : '';
  const NEW_TABLES = ['trip_stops', 'trip_stop_photos', 'trip_members', 'trip_invitations', 'trip_share_links'];

  it('comes right after the local foods migration and runs in one transaction', () => {
    expect(dir).toBeDefined();
    expect(dirs.indexOf(dir!)).toBe(dirs.findIndex((entry) => entry.endsWith('_local_foods_passport')) + 1);
    const topLevel = body.replace(/DO \$\$[\s\S]*?\$\$;/g, '');
    expect(topLevel.match(/^\s*(BEGIN|COMMIT|ROLLBACK|START TRANSACTION)\b/gim)?.map((m) => m.trim())).toEqual(['BEGIN', 'COMMIT']);
  });

  it('creates two enums and five tables and only adds one column to an existing table', () => {
    expect([...body.matchAll(/CREATE TABLE "(\w+)"/g)].map((m) => m[1])).toEqual(NEW_TABLES);
    expect([...body.matchAll(/CREATE TYPE "(\w+)"/g)].map((m) => m[1])).toEqual(['trip_role', 'invitation_status']);
    expect(body).not.toMatch(/\b(DROP|TRUNCATE|RENAME|GRANT)\b/i);
    expect(body).not.toMatch(/\bDELETE\s+FROM\b|ALTER\s+COLUMN/i);
    expect(body).toContain('ALTER TABLE "trip_destinations" ADD COLUMN "position" INTEGER NOT NULL DEFAULT 0;');
    // The only UPDATE fills the new column from the existing order.
    expect([...body.matchAll(/\bUPDATE\s+"(\w+)"/g)].map((m) => m[1])).toEqual(['trip_destinations']);
    expect(body).toMatch(/row_number\(\) OVER \(PARTITION BY "trip_id" ORDER BY "created_at", "id"\)/);
    const altered = new Set([...body.matchAll(/ALTER TABLE "(\w+)"/g)].map((m) => m[1]));
    expect(altered).toEqual(new Set(['trip_destinations', ...NEW_TABLES]));
  });

  it('keeps the Supabase Data API roles away from the new tables', () => {
    for (const table of NEW_TABLES) {
      expect(body).toMatch(new RegExp(`ALTER TABLE "${table}" ENABLE ROW LEVEL SECURITY;`));
    }
    expect(body).toMatch(/REVOKE ALL ON TABLE "trip_stops", "trip_stop_photos", "trip_members", '\s*\|\| '"trip_invitations", "trip_share_links" FROM %I/);
  });

  it.each([
    'trip_destinations_position_range',
    'trip_stops_day_number_range',
    'trip_stops_position_range',
    'trip_stops_name_valid',
    'trip_stops_note_length',
    'trip_stops_start_time_format',
    'trip_stops_address_length',
    'trip_stops_coordinates_valid',
    'trip_stop_photos_content_type_valid',
    'trip_stop_photos_byte_size_valid',
    'trip_invitations_email_valid',
    'trip_invitations_responded_matches_status',
    'trip_share_links_token_hash_format',
  ])('defines CHECK constraint %s', (name) => {
    expect(body).toMatch(new RegExp(`ADD CONSTRAINT "${name}"\\s+CHECK`));
  });

  it('cascades with the trip, keeps one pending invitation per e-mail and one active link per trip', () => {
    for (const table of NEW_TABLES) {
      expect(body).toMatch(new RegExp(`"${table}_trip_id_fkey" FOREIGN KEY \\("trip_id"\\) REFERENCES "trips"\\("id"\\) ON DELETE CASCADE`));
    }
    expect(body).toMatch(/"trip_stops_trip_destination_id_fkey" FOREIGN KEY \("trip_destination_id"\) REFERENCES "trip_destinations"\("id"\) ON DELETE SET NULL/);
    expect(body).toMatch(/"trip_stop_photos_uploaded_by_fkey" FOREIGN KEY \("uploaded_by"\) REFERENCES "users"\("id"\) ON DELETE SET NULL/);
    expect(body).toMatch(/"trip_members_user_id_fkey" FOREIGN KEY \("user_id"\) REFERENCES "users"\("id"\) ON DELETE CASCADE/);
    expect(body).toContain('CONSTRAINT "trip_members_pkey" PRIMARY KEY ("trip_id","user_id")');
    expect(body).toMatch(/UNIQUE INDEX "trip_invitations_one_pending_per_email"\s+ON "trip_invitations"\("trip_id", "email"\) WHERE "status" = 'PENDING'/);
    expect(body).toMatch(/UNIQUE INDEX "trip_share_links_one_active_per_trip"\s+ON "trip_share_links"\("trip_id"\) WHERE "revoked_at" IS NULL/);
    expect(body).toMatch(/UNIQUE INDEX "trip_share_links_token_hash_key" ON "trip_share_links"\("token_hash"\)/);
  });
});

describe('local food places migration (additive)', () => {
  const dirs = readdirSync(migrationsDir).filter((entry) => /^\d{14}_/.test(entry)).sort();
  const dir = dirs.find((entry) => entry.endsWith('_local_food_places'));
  const body = dir
    ? readFileSync(`${migrationsDir}${dir}/migration.sql`, 'utf8')
        .split('\n')
        .filter((line) => !line.trimStart().startsWith('--'))
        .join('\n')
    : '';

  it('follows the itinerary and collaboration migration and runs in one transaction', () => {
    expect(dir).toBeDefined();
    expect(dirs.indexOf(dir!)).toBe(dirs.findIndex((entry) => entry.endsWith('_itinerary_collaboration')) + 1);
    const topLevel = body.replace(/DO \$\$[\s\S]*?\$\$;/g, '');
    expect(topLevel.match(/^\s*(BEGIN|COMMIT|ROLLBACK|START TRANSACTION)\b/gim)?.map((m) => m.trim())).toEqual(['BEGIN', 'COMMIT']);
  });

  it('creates only the link table and never changes existing tables or rows', () => {
    expect([...body.matchAll(/CREATE TABLE "(\w+)"/g)].map((m) => m[1])).toEqual(['local_food_places']);
    expect([...body.matchAll(/CREATE (?:UNIQUE )?INDEX "(\w+)"/g)].map((m) => m[1])).toEqual(['local_food_places_city_id_idx']);
    expect(body).not.toMatch(/\b(DROP|TRUNCATE|RENAME|GRANT|CREATE TYPE)\b/i);
    expect(body).not.toMatch(/\bDELETE\s+FROM\b|\bUPDATE\s+"?\w+"?\s+SET\b|ALTER\s+COLUMN/i);
    const altered = new Set([...body.matchAll(/ALTER TABLE "(\w+)"/g)].map((m) => m[1]));
    expect(altered).toEqual(new Set(['local_food_places']));
    expect([...body.matchAll(/INSERT INTO "(\w+)"/g)].map((m) => m[1])).toEqual(['local_food_places']);
  });

  it('links a dish to a city once, cascades with both, and copies the existing links without duplicates', () => {
    expect(body).toContain('CONSTRAINT "local_food_places_pkey" PRIMARY KEY ("food_id","city_id")');
    expect(body).toMatch(/"covers_region" BOOLEAN NOT NULL DEFAULT false/);
    expect(body).toMatch(/"local_food_places_food_id_fkey" FOREIGN KEY \("food_id"\) REFERENCES "local_foods"\("id"\) ON DELETE CASCADE/);
    expect(body).toMatch(/"local_food_places_city_id_fkey" FOREIGN KEY \("city_id"\) REFERENCES "cities"\("id"\) ON DELETE CASCADE/);
    expect(body).toMatch(/SELECT DISTINCT "id", "city_id", false\s+FROM "local_foods"\s+WHERE "city_id" IS NOT NULL\s+ON CONFLICT \("food_id", "city_id"\) DO NOTHING;/);
  });

  it('keeps the Supabase Data API roles away from the new table', () => {
    expect(body).toMatch(/ALTER TABLE "local_food_places" ENABLE ROW LEVEL SECURITY;/);
    expect(body).toMatch(/REVOKE ALL ON TABLE "local_food_places" FROM %I/);
  });
});

describe('trip sharing (invitation links) migration (additive)', () => {
  const dirs = readdirSync(migrationsDir).filter((entry) => /^\d{14}_/.test(entry)).sort();
  const dir = dirs.find((entry) => entry.endsWith('_trip_sharing'));
  const body = dir
    ? readFileSync(`${migrationsDir}${dir}/migration.sql`, 'utf8')
        .split('\n')
        .filter((line) => !line.trimStart().startsWith('--'))
        .join('\n')
    : '';
  const topLevel = body.replace(/DO \$\$[\s\S]*?\$\$;/g, '');

  it('comes right after local food places, and runs in one transaction', () => {
    expect(dir).toBeDefined();
    expect(dirs.indexOf(dir!)).toBe(dirs.findIndex((entry) => entry.endsWith('_local_food_places')) + 1);
    expect(topLevel.match(/^\s*(BEGIN|COMMIT|ROLLBACK|START TRANSACTION)\b/gim)?.map((m) => m.trim())).toEqual(['BEGIN', 'COMMIT']);
  });

  it('builds on the existing trip_role and trip_members: one new table and one new column', () => {
    expect(body).not.toMatch(/CREATE TYPE/);
    expect([...body.matchAll(/CREATE TABLE "(\w+)"/g)].map((m) => m[1])).toEqual(['trip_invites']);
    expect(body).toContain('ALTER TABLE "trip_members" ADD COLUMN "invite_id" UUID;');
    expect(body).toMatch(/"role" "trip_role" NOT NULL/);
    expect(body).not.toMatch(/\b(DROP|TRUNCATE|RENAME|GRANT|TRIGGER|FUNCTION)\b/i);
    expect(body).not.toMatch(/\bDELETE\s+FROM\b|\bUPDATE\s+"?\w+"?\s+SET\b|\bINSERT\s+INTO\b|ALTER\s+COLUMN/i);
    const altered = new Set([...body.matchAll(/ALTER TABLE "(\w+)"/g)].map((m) => m[1]));
    expect(altered).toEqual(new Set(['trip_members', 'trip_invites']));
    expect(body).toMatch(/"trip_members_invite_id_fkey" FOREIGN KEY \("invite_id"\) REFERENCES "trip_invites"\("id"\) ON DELETE SET NULL/);
    expect(body).toMatch(/"trip_invites_trip_id_fkey" FOREIGN KEY \("trip_id"\) REFERENCES "trips"\("id"\) ON DELETE CASCADE/);
  });

  it('stores only a token hash and keeps links single-use and revocable', () => {
    expect(body).toMatch(/CREATE UNIQUE INDEX "trip_invites_token_hash_key" ON "trip_invites"\("token_hash"\)/);
    expect(body).toMatch(/CHECK \("token_hash" ~ '\^\[0-9a-f\]\{64\}\$'\)/);
    expect(body).toMatch(/CHECK \("accepted_at" IS NULL OR "revoked_at" IS NULL\)/);
    expect(body).toMatch(/CHECK \("expires_at" > "created_at"\)/);
    expect(body).not.toMatch(/"token"\s+TEXT/);
  });

  it('keeps the Supabase Data API roles away from the new table', () => {
    expect(body).toMatch(/ALTER TABLE "trip_invites" ENABLE ROW LEVEL SECURITY;/);
    expect(body).toMatch(/REVOKE ALL ON TABLE "trip_invites" FROM %I/);
  });
});

describe('local food featured rank migration (additive)', () => {
  const dirs = readdirSync(migrationsDir).filter((entry) => /^\d{14}_/.test(entry)).sort();
  const dir = dirs.find((entry) => entry.endsWith('_local_food_featured_rank'));
  const body = dir
    ? readFileSync(`${migrationsDir}${dir}/migration.sql`, 'utf8')
        .split('\n')
        .filter((line) => !line.trimStart().startsWith('--'))
        .join('\n')
    : '';

  it('comes right after trip sharing, and runs in one transaction', () => {
    expect(dir).toBeDefined();
    expect(dirs.indexOf(dir!)).toBe(dirs.findIndex((entry) => entry.endsWith('_trip_sharing')) + 1);
    expect(body.match(/^\s*(BEGIN|COMMIT|ROLLBACK|START TRANSACTION)\b/gim)?.map((m) => m.trim())).toEqual(['BEGIN', 'COMMIT']);
  });

  it('only adds one nullable column with its check to local_food_places', () => {
    expect([...body.matchAll(/ALTER TABLE "(\w+)"/g)].map((m) => m[1])).toEqual(['local_food_places', 'local_food_places']);
    expect(body).toMatch(/ADD COLUMN "featured_rank" SMALLINT;/);
    expect(body).toMatch(/CHECK \("featured_rank" IS NULL OR "featured_rank" BETWEEN 1 AND 99\)/);
    expect(body).not.toMatch(/\b(DROP|TRUNCATE|RENAME|GRANT|REVOKE|INSERT|CREATE)\b/i);
    expect(body).not.toMatch(/\bDELETE\s+FROM\b/i);
    expect(body).not.toMatch(/NOT NULL|DEFAULT/i);
  });

  it('ranks exactly one existing link: Aydın İnciri in Aydın, only where no rank is set', () => {
    const updates = [...body.matchAll(/UPDATE\s+"(\w+)"/g)].map((m) => m[1]);
    expect(updates).toEqual(['local_food_places']);
    expect(body).toMatch(/SET "featured_rank" = 1\b/);
    expect(body).toMatch(/f\."name" = 'Aydın İnciri'/);
    expect(body).toMatch(/c\."slug" = 'aydin'/);
    expect(body).toMatch(/p\."featured_rank" IS NULL/);
  });
});

describe('country postcards migration (additive)', () => {
  const dirs = readdirSync(migrationsDir).filter((entry) => /^\d{14}_/.test(entry)).sort();
  const dir = dirs.find((entry) => entry.endsWith('_country_postcards'));
  const body = dir
    ? readFileSync(`${migrationsDir}${dir}/migration.sql`, 'utf8')
        .split('\n')
        .filter((line) => !line.trimStart().startsWith('--'))
        .join('\n')
    : '';
  const topLevel = body.replace(/DO \$\$[\s\S]*?\$\$;/g, '');

  it('is the newest migration, after local food featured rank, and runs in one transaction', () => {
    expect(dir).toBeDefined();
    expect(dirs.at(-1)).toBe(dir);
    expect(dirs.indexOf(dir!)).toBe(dirs.findIndex((entry) => entry.endsWith('_local_food_featured_rank')) + 1);
    expect(topLevel.match(/^\s*(BEGIN|COMMIT|ROLLBACK|START TRANSACTION)\b/gim)?.map((m) => m.trim())).toEqual(['BEGIN', 'COMMIT']);
  });

  it('only creates country_postcards: one per user and country, gone with the user', () => {
    expect([...body.matchAll(/CREATE TABLE "(\w+)"/g)].map((m) => m[1])).toEqual(['country_postcards']);
    expect(new Set([...body.matchAll(/ALTER TABLE "(\w+)"/g)].map((m) => m[1]))).toEqual(new Set(['country_postcards']));
    expect(body).toMatch(/CONSTRAINT "country_postcards_pkey" PRIMARY KEY \("user_id","country_code"\)/);
    expect(body).toMatch(/FOREIGN KEY \("user_id"\) REFERENCES "users"\("id"\) ON DELETE CASCADE/);
    expect(body).toMatch(/FOREIGN KEY \("country_code"\) REFERENCES "countries"\("code"\) ON DELETE RESTRICT/);
    expect(body).not.toMatch(/\b(DROP|TRUNCATE|RENAME|GRANT|TRIGGER|FUNCTION|CREATE TYPE)\b/i);
    expect(body).not.toMatch(/\bDELETE\s+FROM\b|\bUPDATE\s+"?\w+"?\s+SET\b|\bINSERT\s+INTO\b|ALTER\s+COLUMN/i);
  });

  it('limits the note to 280 characters and the photo to the stop photo rules', () => {
    expect(body).toMatch(/CHECK \(char_length\("note"\) BETWEEN 1 AND 280 AND "note" ~ '\[\^\[:space:\]\]'\)/);
    expect(body).toMatch(/"photo_content_type" IN \('image\/jpeg', 'image\/png', 'image\/webp'\)/);
    expect(body).toMatch(/"photo_byte_size" BETWEEN 1 AND 3145728 AND "photo_byte_size" = octet_length\("photo_data"\)/);
  });

  it('keeps the Supabase Data API roles away from the new table', () => {
    expect(body).toMatch(/ALTER TABLE "country_postcards" ENABLE ROW LEVEL SECURITY;/);
    expect(body).toMatch(/REVOKE ALL ON TABLE "country_postcards" FROM %I/);
  });
});
