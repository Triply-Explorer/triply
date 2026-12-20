-- =============================================================================
-- Triply — additive migration: shared trips (travellers and invitations)
--
-- STATUS: PREPARED FOR REVIEW — tested on a disposable local PostgreSQL only, as an upgrade of
-- a database that already held users, trips, routes, favorites and passport stamps.
--
-- What it adds:
--   * trip_role      — OWNER, EDITOR, VIEWER.
--   * trip_members   — who travels on a trip and with which role. One row per (trip, user):
--                      the primary key makes adding the same person twice impossible.
--                      Every existing trip gets its owner as an OWNER row (Part 4).
--   * trip_invites   — invitation links. Only the SHA-256 hash of the token is stored (the
--                      token itself is shown once, when the invite is created). An invite is
--                      for EDITOR or VIEWER, expires (the API uses 7 days), is used once
--                      (accepted_at) and can be revoked (revoked_at).
--
-- Owner rule: trips.user_id stays the one source of truth for ownership. A trigger on the
-- NEW table trip_members keeps the OWNER row in step with it: role = OWNER exactly when
-- user_id = trips.user_id. So an invite or a bug can never make someone else an owner.
--
-- Part 1 follows the format of `prisma migrate diff --script` (Prisma 7.10.1); confirm with
--   npx prisma migrate diff --from-migrations prisma/migrations --to-schema prisma/schema.prisma --script
-- (expected: an empty migration). Parts 2-5 are hand-written like the earlier migrations.
--
-- Safety: additive only. One enum, two new tables, their indexes, foreign keys, CHECKs and one
-- trigger on trip_members. No existing table, column or row is changed; the only rows written
-- are the new OWNER rows in trip_members. Deleting a trip deletes its members and invites;
-- deleting a user deletes their memberships and the invites they created.
--
-- Rollback (no data outside these tables is lost):
--   DROP TABLE "trip_members"; DROP TABLE "trip_invites";
--   DROP FUNCTION "trip_members_owner_matches_trip"(); DROP TYPE "trip_role";
-- =============================================================================

BEGIN;

-- Part 1 — enum, tables, indexes, foreign keys -----------------------------------
-- CreateEnum
CREATE TYPE "trip_role" AS ENUM ('OWNER', 'EDITOR', 'VIEWER');

-- CreateTable
CREATE TABLE "trip_members" (
    "trip_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "role" "trip_role" NOT NULL,
    "invite_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "trip_members_pkey" PRIMARY KEY ("trip_id","user_id")
);

-- CreateTable
CREATE TABLE "trip_invites" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "trip_id" UUID NOT NULL,
    "created_by" UUID NOT NULL,
    "role" "trip_role" NOT NULL,
    "token_hash" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "accepted_at" TIMESTAMPTZ(6),
    "accepted_by" UUID,
    "revoked_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "trip_invites_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "trip_members_user_id_idx" ON "trip_members"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "trip_invites_token_hash_key" ON "trip_invites"("token_hash");

-- CreateIndex
CREATE INDEX "trip_invites_trip_id_created_at_idx" ON "trip_invites"("trip_id", "created_at");

-- AddForeignKey
ALTER TABLE "trip_members" ADD CONSTRAINT "trip_members_trip_id_fkey" FOREIGN KEY ("trip_id") REFERENCES "trips"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trip_members" ADD CONSTRAINT "trip_members_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trip_members" ADD CONSTRAINT "trip_members_invite_id_fkey" FOREIGN KEY ("invite_id") REFERENCES "trip_invites"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trip_invites" ADD CONSTRAINT "trip_invites_trip_id_fkey" FOREIGN KEY ("trip_id") REFERENCES "trips"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trip_invites" ADD CONSTRAINT "trip_invites_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trip_invites" ADD CONSTRAINT "trip_invites_accepted_by_fkey" FOREIGN KEY ("accepted_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Part 2 — custom CHECK constraints (hand-written) ---------------------------

-- An invite never makes an owner.
ALTER TABLE "trip_invites" ADD CONSTRAINT "trip_invites_role_not_owner"
    CHECK ("role" <> 'OWNER');
-- Hex SHA-256 of the token, never the token.
ALTER TABLE "trip_invites" ADD CONSTRAINT "trip_invites_token_hash_format"
    CHECK ("token_hash" ~ '^[0-9a-f]{64}$');
ALTER TABLE "trip_invites" ADD CONSTRAINT "trip_invites_expiry_after_creation"
    CHECK ("expires_at" > "created_at");
-- Used once: who accepted it is only known for an accepted invite (null again if that
-- account is deleted), and an accepted invite cannot be revoked afterwards.
ALTER TABLE "trip_invites" ADD CONSTRAINT "trip_invites_accepted_state"
    CHECK ("accepted_by" IS NULL OR "accepted_at" IS NOT NULL);
ALTER TABLE "trip_invites" ADD CONSTRAINT "trip_invites_accepted_or_revoked"
    CHECK ("accepted_at" IS NULL OR "revoked_at" IS NULL);


-- Part 3 — the OWNER row always matches trips.user_id (trigger on the new table) -----

CREATE FUNCTION "trip_members_owner_matches_trip"() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path = pg_catalog, public
AS $$
DECLARE
    trip_owner uuid;
BEGIN
    SELECT "user_id" INTO trip_owner FROM "trips" WHERE "id" = NEW."trip_id";
    IF (NEW."role" = 'OWNER') IS DISTINCT FROM (NEW."user_id" = trip_owner) THEN
        RAISE EXCEPTION 'trip_members: role OWNER must be exactly the trip''s owner'
            USING ERRCODE = 'check_violation', CONSTRAINT = 'trip_members_owner_matches_trip';
    END IF;
    RETURN NEW;
END
$$;

CREATE TRIGGER "trip_members_owner_matches_trip"
    BEFORE INSERT OR UPDATE OF "trip_id", "user_id", "role" ON "trip_members"
    FOR EACH ROW EXECUTE FUNCTION "trip_members_owner_matches_trip"();


-- Part 4 — every existing trip's owner becomes its OWNER member -----------------

INSERT INTO "trip_members" ("trip_id", "user_id", "role", "created_at")
SELECT "id", "user_id", 'OWNER', "created_at"
FROM "trips"
ON CONFLICT ("trip_id", "user_id") DO NOTHING;


-- Part 5 — no access for the Supabase Data API roles -------------------------

ALTER TABLE "trip_members" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "trip_invites" ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON FUNCTION "trip_members_owner_matches_trip"() FROM PUBLIC;

DO $$
DECLARE
    api_role text;
BEGIN
    FOREACH api_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = api_role) THEN
            EXECUTE format('REVOKE ALL ON TABLE "trip_members", "trip_invites" FROM %I', api_role);
            EXECUTE format('REVOKE ALL ON FUNCTION "trip_members_owner_matches_trip"() FROM %I', api_role);
        END IF;
    END LOOP;
END
$$;

COMMIT;
