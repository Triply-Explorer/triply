-- =============================================================================
-- Triply — additive migration: curated local foods and the digital passport
-- (api-contract §7.4 local foods, §7.5 passport; database-architecture §4.2, §4.6)
--
-- STATUS: PREPARED FOR REVIEW — tested on a disposable local PostgreSQL 16 only, on an empty
-- schema and as an upgrade of a database with catalog, users, favorites and trips.
--
-- Part 1 follows the format of `prisma migrate diff --script` (Prisma 7.10.1), written by hand
-- because the Prisma schema engine could not be downloaded in the authoring environment.
-- Confirm with `npx prisma migrate diff --from-migrations prisma/migrations
-- --to-schema prisma/schema.prisma --script` (expected: empty; may need a shadow database).
--
-- Differences from the original design, on purpose:
--   * local_foods.city_id has a plain foreign key to cities(id). The planned composite key
--     (city_id, country_code) would need a new unique index on the existing cities table;
--     the seed checks that a speciality's city lies in the food's country instead.
--   * local_foods.source_url (the deferred column L5 of data-sourcing-strategy) is added now:
--     every curated text carries its reference.
--   * country_visits.first_visited_on is checked against "not in the future" by the API,
--     not by a CHECK (a CHECK must not depend on the current date).
--
-- Safety: additive only. One enum, two new tables, their indexes and foreign keys; existing
-- tables and rows are not changed.
-- =============================================================================

BEGIN;

-- Part 1 — enum, tables, indexes, foreign keys ---------------------------------
-- CreateEnum
CREATE TYPE "visit_source" AS ENUM ('MANUAL', 'TRIP');

-- CreateTable
CREATE TABLE "local_foods" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "country_code" CHAR(2) NOT NULL,
    "city_id" UUID,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "source_url" TEXT,
    "image_url" TEXT,
    "image_attribution" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "local_foods_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "country_visits" (
    "user_id" UUID NOT NULL,
    "country_code" CHAR(2) NOT NULL,
    "first_visited_on" DATE,
    "source" "visit_source" NOT NULL DEFAULT 'MANUAL',
    "trip_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "country_visits_pkey" PRIMARY KEY ("user_id","country_code")
);

-- CreateIndex
CREATE INDEX "local_foods_city_id_idx" ON "local_foods"("city_id");

-- CreateIndex
CREATE UNIQUE INDEX "local_foods_country_code_name_key" ON "local_foods"("country_code", "name");

-- CreateIndex
CREATE INDEX "country_visits_user_id_created_at_idx" ON "country_visits"("user_id", "created_at");

-- AddForeignKey
ALTER TABLE "local_foods" ADD CONSTRAINT "local_foods_country_code_fkey" FOREIGN KEY ("country_code") REFERENCES "countries"("code") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "local_foods" ADD CONSTRAINT "local_foods_city_id_fkey" FOREIGN KEY ("city_id") REFERENCES "cities"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "country_visits" ADD CONSTRAINT "country_visits_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "country_visits" ADD CONSTRAINT "country_visits_country_code_fkey" FOREIGN KEY ("country_code") REFERENCES "countries"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "country_visits" ADD CONSTRAINT "country_visits_trip_id_fkey" FOREIGN KEY ("trip_id") REFERENCES "trips"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Part 2 — custom CHECK constraints (hand-written) ---------------------------

ALTER TABLE "local_foods" ADD CONSTRAINT "local_foods_name_not_blank"
    CHECK ("name" ~ '[^[:space:]]' AND char_length("name") <= 100);
ALTER TABLE "local_foods" ADD CONSTRAINT "local_foods_description_not_blank"
    CHECK ("description" ~ '[^[:space:]]' AND char_length("description") <= 600);
ALTER TABLE "local_foods" ADD CONSTRAINT "local_foods_source_url_https"
    CHECK ("source_url" IS NULL OR ("source_url" ~ '^https://[^[:space:]]+$' AND char_length("source_url") <= 2048));
ALTER TABLE "local_foods" ADD CONSTRAINT "local_foods_image_url_https"
    CHECK ("image_url" IS NULL OR ("image_url" ~ '^https://[^[:space:]]+$' AND char_length("image_url") <= 2048));
-- A trip-made stamp names its trip; a manual stamp may not.
ALTER TABLE "country_visits" ADD CONSTRAINT "country_visits_trip_matches_source"
    CHECK ("source" = 'TRIP' OR "trip_id" IS NULL);
ALTER TABLE "country_visits" ADD CONSTRAINT "country_visits_first_visited_on_range"
    CHECK ("first_visited_on" IS NULL OR "first_visited_on" >= DATE '1900-01-01');

-- Part 3 — no access for the Supabase Data API roles -------------------------

ALTER TABLE "local_foods" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "country_visits" ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
    api_role text;
BEGIN
    FOREACH api_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = api_role) THEN
            EXECUTE format('REVOKE ALL ON TABLE "local_foods", "country_visits" FROM %I', api_role);
        END IF;
    END LOOP;
END
$$;

COMMIT;
