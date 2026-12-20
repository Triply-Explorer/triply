-- =============================================================================
-- Triply — additive migration: invitation links (api-contract §7.13)
--
-- STATUS: PREPARED FOR REVIEW — tested on a disposable local PostgreSQL 16 only, as an upgrade
-- of a database at 20261219120000_local_food_places (with trips, members, e-mail invitations).
--
-- Rewritten when this branch was merged with main: main's 20261218120000_itinerary_collaboration
-- already creates "trip_role" (EDITOR, VIEWER) and "trip_members" (the owner stays
-- trips.user_id and is never a member row). This migration therefore only adds what the
-- invitation links need on top of them:
--   * trip_invites            — invitation links. Only the SHA-256 hash of the token is stored
--                               (the token is shown once, when the link is created). A link is
--                               for EDITOR or VIEWER, expires (the API uses 7 days), is used
--                               once (accepted_at) and can be revoked (revoked_at).
--   * trip_members.invite_id  — the link a member joined with (null for e-mail invitations).
--
-- Part 1 follows the format of `prisma migrate diff --script` (Prisma 7.10.1); confirm with
--   npx prisma migrate diff --from-migrations prisma/migrations --to-schema prisma/schema.prisma --script
-- (expected: an empty migration). Parts 2-3 are hand-written like the earlier migrations.
--
-- Safety: additive only. One new table, one new nullable column, their indexes, foreign keys
-- and CHECKs. No existing row is changed. Deleting a trip deletes its links; deleting a user
-- deletes the links they created.
--
-- Rollback: ALTER TABLE "trip_members" DROP COLUMN "invite_id"; DROP TABLE "trip_invites";
-- =============================================================================

BEGIN;

-- Part 1 — table, column, indexes, foreign keys ----------------------------------
-- AlterTable
ALTER TABLE "trip_members" ADD COLUMN "invite_id" UUID;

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
CREATE UNIQUE INDEX "trip_invites_token_hash_key" ON "trip_invites"("token_hash");

-- CreateIndex
CREATE INDEX "trip_invites_trip_id_created_at_idx" ON "trip_invites"("trip_id", "created_at");

-- CreateIndex
CREATE INDEX "trip_invites_created_by_idx" ON "trip_invites"("created_by");

-- CreateIndex
CREATE INDEX "trip_invites_accepted_by_idx" ON "trip_invites"("accepted_by");

-- CreateIndex
CREATE INDEX "trip_members_invite_id_idx" ON "trip_members"("invite_id");

-- AddForeignKey
ALTER TABLE "trip_members" ADD CONSTRAINT "trip_members_invite_id_fkey" FOREIGN KEY ("invite_id") REFERENCES "trip_invites"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trip_invites" ADD CONSTRAINT "trip_invites_trip_id_fkey" FOREIGN KEY ("trip_id") REFERENCES "trips"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trip_invites" ADD CONSTRAINT "trip_invites_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trip_invites" ADD CONSTRAINT "trip_invites_accepted_by_fkey" FOREIGN KEY ("accepted_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Part 2 — custom CHECK constraints (hand-written) ---------------------------

-- Hex SHA-256 of the token, never the token.
ALTER TABLE "trip_invites" ADD CONSTRAINT "trip_invites_token_hash_format"
    CHECK ("token_hash" ~ '^[0-9a-f]{64}$');
ALTER TABLE "trip_invites" ADD CONSTRAINT "trip_invites_expiry_after_creation"
    CHECK ("expires_at" > "created_at");
-- Used once: who accepted it is only known for an accepted link (null again if that account
-- is deleted), and an accepted link cannot be revoked afterwards.
ALTER TABLE "trip_invites" ADD CONSTRAINT "trip_invites_accepted_state"
    CHECK ("accepted_by" IS NULL OR "accepted_at" IS NOT NULL);
ALTER TABLE "trip_invites" ADD CONSTRAINT "trip_invites_accepted_or_revoked"
    CHECK ("accepted_at" IS NULL OR "revoked_at" IS NULL);


-- Part 3 — no access for the Supabase Data API roles -------------------------

ALTER TABLE "trip_invites" ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
    api_role text;
BEGIN
    FOREACH api_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = api_role) THEN
            EXECUTE format('REVOKE ALL ON TABLE "trip_invites" FROM %I', api_role);
        END IF;
    END LOOP;
END
$$;

COMMIT;
