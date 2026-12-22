-- =============================================================================
-- Triply — additive migration: postcards to past me (My World)
--
-- STATUS: PREPARED FOR REVIEW — tested on a disposable local PostgreSQL 17 only, as an upgrade
-- of a database at 20261220120000_local_food_featured_rank. Not applied to Supabase.
--
-- What: country_postcards — at most one postcard per user and country (primary key), a note
-- of 1-280 characters and an optional photo (same types and size limit as trip stop photos,
-- stored in the row). The API writes one only for a country in the user's passport and only
-- ever reads the signed-in user's rows.
--
-- Part 1 follows the format of `prisma migrate diff --script` (Prisma 7.10.1); confirm with
--   npx prisma migrate diff --from-migrations prisma/migrations --to-schema prisma/schema.prisma --script
-- (expected: an empty migration). Parts 2-3 are hand-written like the earlier migrations.
--
-- Safety: additive only. One new table, its foreign keys and CHECKs. No existing table, column
-- or row is changed. Deleting a user deletes their postcards; a country with postcards cannot
-- be deleted (like country_visits).
--
-- Rollback: DROP TABLE "country_postcards";
-- =============================================================================

BEGIN;

-- Part 1 — table, foreign keys ----------------------------------------------------
-- CreateTable
CREATE TABLE "country_postcards" (
    "user_id" UUID NOT NULL,
    "country_code" CHAR(2) NOT NULL,
    "note" TEXT NOT NULL,
    "photo_content_type" TEXT,
    "photo_byte_size" INTEGER,
    "photo_data" BYTEA,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "country_postcards_pkey" PRIMARY KEY ("user_id","country_code")
);

-- AddForeignKey
ALTER TABLE "country_postcards" ADD CONSTRAINT "country_postcards_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "country_postcards" ADD CONSTRAINT "country_postcards_country_code_fkey" FOREIGN KEY ("country_code") REFERENCES "countries"("code") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Part 2 — custom CHECK constraints (hand-written) ---------------------------

-- char_length counts code points, as the API does.
ALTER TABLE "country_postcards" ADD CONSTRAINT "country_postcards_note_valid"
    CHECK (char_length("note") BETWEEN 1 AND 280 AND "note" ~ '[^[:space:]]');
-- The photo columns are set together or not at all.
ALTER TABLE "country_postcards" ADD CONSTRAINT "country_postcards_photo_complete"
    CHECK (("photo_data" IS NULL) = ("photo_content_type" IS NULL)
       AND ("photo_data" IS NULL) = ("photo_byte_size" IS NULL));
ALTER TABLE "country_postcards" ADD CONSTRAINT "country_postcards_photo_content_type_valid"
    CHECK ("photo_content_type" IS NULL OR "photo_content_type" IN ('image/jpeg', 'image/png', 'image/webp'));
ALTER TABLE "country_postcards" ADD CONSTRAINT "country_postcards_photo_byte_size_valid"
    CHECK ("photo_byte_size" IS NULL
       OR ("photo_byte_size" BETWEEN 1 AND 3145728 AND "photo_byte_size" = octet_length("photo_data")));


-- Part 3 — no access for the Supabase Data API roles -------------------------

ALTER TABLE "country_postcards" ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
    api_role text;
BEGIN
    FOREACH api_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = api_role) THEN
            EXECUTE format('REVOKE ALL ON TABLE "country_postcards" FROM %I', api_role);
        END IF;
    END LOOP;
END
$$;

COMMIT;
