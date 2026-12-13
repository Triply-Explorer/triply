-- =============================================================================
-- Triply — additive migration: trips and their destinations (My Trips, Plan a Trip,
-- Add to Trip; api-contract §7.3)
--
-- STATUS: PREPARED FOR REVIEW — tested on a disposable local PostgreSQL 16 only, both on an
-- empty schema and as an upgrade of a database that already held users, favorites and the
-- catalog (all existing rows kept).
--
-- Part 1 follows the format of `prisma migrate diff --script` (Prisma 7.10.1). It was written
-- by hand because the Prisma schema engine could not be downloaded in the authoring
-- environment; confirm with
--   npx prisma migrate diff --from-migrations prisma/migrations --to-schema prisma/schema.prisma --script
-- (expected: an empty migration).
-- Part 2 (CHECK constraints) and Part 3 (Supabase Data API lock-down) are hand-written, like
-- in 20261214120000_auth_profiles_favorites.
--
-- Safety: additive only. Two new tables, their indexes and foreign keys; existing tables and
-- rows are not changed. Deleting a user deletes their trips (same rule as favorites); deleting
-- a trip deletes only its trip_destinations rows; a city that is part of a trip cannot be
-- deleted (the catalog seed never deletes cities).
-- =============================================================================

BEGIN;

-- Part 1 — tables, indexes, foreign keys ---------------------------------------
-- CreateTable
CREATE TABLE "trips" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "start_date" DATE NOT NULL,
    "end_date" DATE NOT NULL,
    "cover_image_url" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "trips_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "trip_destinations" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "trip_id" UUID NOT NULL,
    "city_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "trip_destinations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "trips_user_id_start_date_id_idx" ON "trips"("user_id", "start_date", "id");

-- CreateIndex
CREATE INDEX "trip_destinations_trip_id_created_at_id_idx" ON "trip_destinations"("trip_id", "created_at", "id");

-- CreateIndex
CREATE INDEX "trip_destinations_city_id_idx" ON "trip_destinations"("city_id");

-- CreateIndex
CREATE UNIQUE INDEX "trip_destinations_trip_id_city_id_key" ON "trip_destinations"("trip_id", "city_id");

-- AddForeignKey
ALTER TABLE "trips" ADD CONSTRAINT "trips_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trip_destinations" ADD CONSTRAINT "trip_destinations_trip_id_fkey" FOREIGN KEY ("trip_id") REFERENCES "trips"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trip_destinations" ADD CONSTRAINT "trip_destinations_city_id_fkey" FOREIGN KEY ("city_id") REFERENCES "cities"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Part 2 — custom CHECK constraints (hand-written) ---------------------------

-- The API trims the name; whitespace-only names never reach the table.
ALTER TABLE "trips" ADD CONSTRAINT "trips_name_valid"
    CHECK (char_length("name") BETWEEN 1 AND 120 AND "name" = btrim("name") AND "name" ~ '[^[:space:]]');
-- A one-day trip (start = end) is allowed.
ALTER TABLE "trips" ADD CONSTRAINT "trips_date_range"
    CHECK ("end_date" >= "start_date");
-- Only the URL is stored; the server never downloads it.
ALTER TABLE "trips" ADD CONSTRAINT "trips_cover_image_url_https"
    CHECK ("cover_image_url" IS NULL OR ("cover_image_url" ~ '^https://[^[:space:]]+$' AND char_length("cover_image_url") <= 2048));

-- Part 3 — no access for the Supabase Data API roles -------------------------

ALTER TABLE "trips" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "trip_destinations" ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
    api_role text;
BEGIN
    FOREACH api_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = api_role) THEN
            EXECUTE format('REVOKE ALL ON TABLE "trips", "trip_destinations" FROM %I', api_role);
        END IF;
    END LOOP;
END
$$;

COMMIT;
