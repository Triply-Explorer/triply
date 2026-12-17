-- =============================================================================
-- Triply — additive migration: day-by-day itinerary, stop photos, collaboration and
-- sharing (api-contract §7.6–§7.9; database-architecture §4.7; backend-roadmap phases 4–6)
--
-- STATUS: PREPARED FOR REVIEW — tested on a disposable local PostgreSQL 16 only, on an empty
-- schema and as an upgrade of a database with catalog, users, favorites, trips, foods and
-- passport rows (all existing rows kept).
--
-- Part 1 follows the format of `prisma migrate diff --script` (Prisma 7.10.1), written by hand
-- because the Prisma schema engine could not be downloaded in the authoring environment.
-- Confirm with `npx prisma migrate diff --from-migrations prisma/migrations
-- --to-schema prisma/schema.prisma --script` (expected: empty; may need a shadow database).
-- Parts 2–4 (backfill, CHECK constraints, partial unique indexes, Data API lock-down) are
-- hand-written, like in the earlier migrations.
--
-- Differences from the original roadmap design, on purpose:
--   * No trip_days table: a day is the number of a day of the trip (1 = start date). The API
--     returns one entry per day between start and end date, so there is nothing to keep in
--     sync when the dates change. Shortening a trip below a day that still has stops is
--     refused by the API (409).
--   * Stop photos are stored in the database (bytea, at most 3 MB each, at most 6 per stop)
--     instead of Supabase Storage: no extra bucket, service key or orphan clean-up. The API
--     checks the file signature (JPEG, PNG or WebP) and never serves anything else.
--   * Share links store only the SHA-256 of their token (like refresh tokens); the owner sees
--     the full link once, when it is created.
--
-- Safety: additive only. Two enums, five new tables and one new column
-- (trip_destinations.position, filled from the existing creation order). Nothing is deleted.
-- =============================================================================

BEGIN;

-- Part 1 — enums, tables, column, indexes, foreign keys --------------------------
-- CreateEnum
CREATE TYPE "trip_role" AS ENUM ('EDITOR', 'VIEWER');

-- CreateEnum
CREATE TYPE "invitation_status" AS ENUM ('PENDING', 'ACCEPTED', 'DECLINED', 'REVOKED');

-- AlterTable
ALTER TABLE "trip_destinations" ADD COLUMN "position" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "trip_stops" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "trip_id" UUID NOT NULL,
    "trip_destination_id" UUID,
    "day_number" INTEGER NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "name" TEXT NOT NULL,
    "note" TEXT,
    "start_time" TEXT,
    "address" TEXT,
    "latitude" DOUBLE PRECISION,
    "longitude" DOUBLE PRECISION,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "trip_stops_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "trip_stop_photos" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "stop_id" UUID NOT NULL,
    "trip_id" UUID NOT NULL,
    "uploaded_by" UUID,
    "content_type" TEXT NOT NULL,
    "byte_size" INTEGER NOT NULL,
    "data" BYTEA NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "trip_stop_photos_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "trip_members" (
    "trip_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "role" "trip_role" NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "trip_members_pkey" PRIMARY KEY ("trip_id","user_id")
);

-- CreateTable
CREATE TABLE "trip_invitations" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "trip_id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "role" "trip_role" NOT NULL,
    "invited_by" UUID NOT NULL,
    "status" "invitation_status" NOT NULL DEFAULT 'PENDING',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "responded_at" TIMESTAMPTZ(6),

    CONSTRAINT "trip_invitations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "trip_share_links" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "trip_id" UUID NOT NULL,
    "token_hash" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revoked_at" TIMESTAMPTZ(6),

    CONSTRAINT "trip_share_links_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "trip_destinations_trip_id_position_idx" ON "trip_destinations"("trip_id", "position");

-- CreateIndex
CREATE INDEX "trip_stops_trip_id_day_number_position_idx" ON "trip_stops"("trip_id", "day_number", "position");

-- CreateIndex
CREATE INDEX "trip_stops_trip_destination_id_idx" ON "trip_stops"("trip_destination_id");

-- CreateIndex
CREATE INDEX "trip_stop_photos_stop_id_created_at_idx" ON "trip_stop_photos"("stop_id", "created_at");

-- CreateIndex
CREATE INDEX "trip_stop_photos_trip_id_idx" ON "trip_stop_photos"("trip_id");

-- CreateIndex
CREATE INDEX "trip_stop_photos_uploaded_by_idx" ON "trip_stop_photos"("uploaded_by");

-- CreateIndex
CREATE INDEX "trip_members_user_id_idx" ON "trip_members"("user_id");

-- CreateIndex
CREATE INDEX "trip_invitations_trip_id_idx" ON "trip_invitations"("trip_id");

-- CreateIndex
CREATE INDEX "trip_invitations_email_status_idx" ON "trip_invitations"("email", "status");

-- CreateIndex
CREATE INDEX "trip_invitations_invited_by_idx" ON "trip_invitations"("invited_by");

-- CreateIndex
CREATE UNIQUE INDEX "trip_share_links_token_hash_key" ON "trip_share_links"("token_hash");

-- CreateIndex
CREATE INDEX "trip_share_links_trip_id_idx" ON "trip_share_links"("trip_id");

-- AddForeignKey
ALTER TABLE "trip_stops" ADD CONSTRAINT "trip_stops_trip_id_fkey" FOREIGN KEY ("trip_id") REFERENCES "trips"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trip_stops" ADD CONSTRAINT "trip_stops_trip_destination_id_fkey" FOREIGN KEY ("trip_destination_id") REFERENCES "trip_destinations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trip_stop_photos" ADD CONSTRAINT "trip_stop_photos_stop_id_fkey" FOREIGN KEY ("stop_id") REFERENCES "trip_stops"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trip_stop_photos" ADD CONSTRAINT "trip_stop_photos_trip_id_fkey" FOREIGN KEY ("trip_id") REFERENCES "trips"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trip_stop_photos" ADD CONSTRAINT "trip_stop_photos_uploaded_by_fkey" FOREIGN KEY ("uploaded_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trip_members" ADD CONSTRAINT "trip_members_trip_id_fkey" FOREIGN KEY ("trip_id") REFERENCES "trips"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trip_members" ADD CONSTRAINT "trip_members_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trip_invitations" ADD CONSTRAINT "trip_invitations_trip_id_fkey" FOREIGN KEY ("trip_id") REFERENCES "trips"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trip_invitations" ADD CONSTRAINT "trip_invitations_invited_by_fkey" FOREIGN KEY ("invited_by") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trip_share_links" ADD CONSTRAINT "trip_share_links_trip_id_fkey" FOREIGN KEY ("trip_id") REFERENCES "trips"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Part 2 — backfill (hand-written) -------------------------------------------
-- Existing trip cities keep their order: position = rank by (created_at, id) within the trip.
UPDATE "trip_destinations" AS d
SET "position" = ranked.rn - 1
FROM (
    SELECT "id", row_number() OVER (PARTITION BY "trip_id" ORDER BY "created_at", "id") AS rn
    FROM "trip_destinations"
) AS ranked
WHERE ranked."id" = d."id";


-- Part 3 — custom CHECK constraints and partial unique indexes (hand-written) ----

ALTER TABLE "trip_destinations" ADD CONSTRAINT "trip_destinations_position_range"
    CHECK ("position" >= 0);

-- A day of a trip: 1 = the start date. Trips longer than a year are not planned day by day.
ALTER TABLE "trip_stops" ADD CONSTRAINT "trip_stops_day_number_range"
    CHECK ("day_number" BETWEEN 1 AND 366);
ALTER TABLE "trip_stops" ADD CONSTRAINT "trip_stops_position_range"
    CHECK ("position" >= 0);
ALTER TABLE "trip_stops" ADD CONSTRAINT "trip_stops_name_valid"
    CHECK (char_length("name") BETWEEN 1 AND 120 AND "name" = btrim("name") AND "name" ~ '[^[:space:]]');
ALTER TABLE "trip_stops" ADD CONSTRAINT "trip_stops_note_length"
    CHECK ("note" IS NULL OR char_length("note") BETWEEN 1 AND 2000);
-- Local time of day, 24-hour HH:MM.
ALTER TABLE "trip_stops" ADD CONSTRAINT "trip_stops_start_time_format"
    CHECK ("start_time" IS NULL OR "start_time" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$');
ALTER TABLE "trip_stops" ADD CONSTRAINT "trip_stops_address_length"
    CHECK ("address" IS NULL OR char_length("address") BETWEEN 1 AND 300);
-- Both coordinates or none, within range.
ALTER TABLE "trip_stops" ADD CONSTRAINT "trip_stops_coordinates_valid"
    CHECK (("latitude" IS NULL AND "longitude" IS NULL)
        OR ("latitude" BETWEEN -90 AND 90 AND "longitude" BETWEEN -180 AND 180));

ALTER TABLE "trip_stop_photos" ADD CONSTRAINT "trip_stop_photos_content_type_valid"
    CHECK ("content_type" IN ('image/jpeg', 'image/png', 'image/webp'));
ALTER TABLE "trip_stop_photos" ADD CONSTRAINT "trip_stop_photos_byte_size_valid"
    CHECK ("byte_size" BETWEEN 1 AND 3145728 AND "byte_size" = octet_length("data"));

-- Same rule as users.email: trimmed, lower case.
ALTER TABLE "trip_invitations" ADD CONSTRAINT "trip_invitations_email_valid"
    CHECK ("email" = lower(btrim("email")) AND char_length("email") BETWEEN 3 AND 254);
ALTER TABLE "trip_invitations" ADD CONSTRAINT "trip_invitations_responded_matches_status"
    CHECK (("status" = 'PENDING') = ("responded_at" IS NULL));

-- SHA-256 in lower-case hex.
ALTER TABLE "trip_share_links" ADD CONSTRAINT "trip_share_links_token_hash_format"
    CHECK ("token_hash" ~ '^[0-9a-f]{64}$');

-- At most one pending invitation per trip and e-mail, and one active share link per trip.
CREATE UNIQUE INDEX "trip_invitations_one_pending_per_email"
    ON "trip_invitations"("trip_id", "email") WHERE "status" = 'PENDING';
CREATE UNIQUE INDEX "trip_share_links_one_active_per_trip"
    ON "trip_share_links"("trip_id") WHERE "revoked_at" IS NULL;


-- Part 4 — no access for the Supabase Data API roles -------------------------

ALTER TABLE "trip_stops" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "trip_stop_photos" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "trip_members" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "trip_invitations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "trip_share_links" ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
    api_role text;
BEGIN
    FOREACH api_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = api_role) THEN
            EXECUTE format('REVOKE ALL ON TABLE "trip_stops", "trip_stop_photos", "trip_members", '
                || '"trip_invitations", "trip_share_links" FROM %I', api_role);
        END IF;
    END LOOP;
END
$$;

COMMIT;
