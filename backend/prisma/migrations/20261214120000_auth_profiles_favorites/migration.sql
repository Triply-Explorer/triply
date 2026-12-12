-- =============================================================================
-- Triply — additive migration: authentication, user profiles, favorites
--
-- STATUS: PREPARED FOR REVIEW — tested on a disposable local PostgreSQL 17 only.
--
-- Part 1 was generated offline with Prisma 7.10.1:
--   prisma migrate diff --from-schema <schema before> --to-schema prisma/schema.prisma --script
-- Part 2 (CHECK constraints) is hand-written (see docs/database-architecture.md §4.1, §4.6).
-- Part 3 locks the new tables against the Supabase Data API roles (anon, authenticated):
--   row level security on, no policies, privileges revoked. The backend connects as the
--   table owner, which RLS does not restrict. On plain PostgreSQL (no such roles) the
--   REVOKE is skipped.
--
-- Safety: additive only. Three new tables, their indexes and foreign keys; existing tables
-- and rows are not changed (the foreign keys to countries/cities only add ON DELETE rules
-- for rows of the new tables).
-- =============================================================================

BEGIN;

-- Part 1 — Prisma output -------------------------------------------------------
-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "email" TEXT NOT NULL,
    "password_hash" TEXT NOT NULL,
    "display_name" TEXT NOT NULL,
    "avatar_url" TEXT,
    "bio" TEXT,
    "home_country_code" CHAR(2),
    "preferred_currency" CHAR(3),
    "token_version" INTEGER NOT NULL DEFAULT 0,
    "password_changed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "refresh_tokens" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "family_id" UUID NOT NULL,
    "token_hash" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "revoked_at" TIMESTAMPTZ(6),
    "replaced_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "refresh_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "favorites" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "city_id" UUID,
    "country_code" CHAR(2),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "favorites_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "refresh_tokens_token_hash_key" ON "refresh_tokens"("token_hash");

-- CreateIndex
CREATE UNIQUE INDEX "refresh_tokens_replaced_by_id_key" ON "refresh_tokens"("replaced_by_id");

-- CreateIndex
CREATE INDEX "refresh_tokens_user_id_idx" ON "refresh_tokens"("user_id");

-- CreateIndex
CREATE INDEX "refresh_tokens_family_id_idx" ON "refresh_tokens"("family_id");

-- CreateIndex
CREATE INDEX "refresh_tokens_expires_at_idx" ON "refresh_tokens"("expires_at");

-- CreateIndex
CREATE INDEX "favorites_user_id_created_at_idx" ON "favorites"("user_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "favorites_city_id_idx" ON "favorites"("city_id");

-- CreateIndex
CREATE UNIQUE INDEX "favorites_user_id_city_id_key" ON "favorites"("user_id", "city_id");

-- CreateIndex
CREATE UNIQUE INDEX "favorites_user_id_country_code_key" ON "favorites"("user_id", "country_code");

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_home_country_code_fkey" FOREIGN KEY ("home_country_code") REFERENCES "countries"("code") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refresh_tokens" ADD CONSTRAINT "refresh_tokens_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refresh_tokens" ADD CONSTRAINT "refresh_tokens_replaced_by_id_fkey" FOREIGN KEY ("replaced_by_id") REFERENCES "refresh_tokens"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "favorites" ADD CONSTRAINT "favorites_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "favorites" ADD CONSTRAINT "favorites_city_id_fkey" FOREIGN KEY ("city_id") REFERENCES "cities"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "favorites" ADD CONSTRAINT "favorites_country_code_fkey" FOREIGN KEY ("country_code") REFERENCES "countries"("code") ON DELETE CASCADE ON UPDATE CASCADE;


-- Part 2 — custom CHECK constraints (hand-written) ---------------------------

-- The API trims and lowercases e-mails, so the unique index is case-insensitive.
ALTER TABLE "users" ADD CONSTRAINT "users_email_normalized"
    CHECK ("email" = lower(btrim("email")) AND char_length("email") BETWEEN 3 AND 254 AND position('@' IN "email") > 1);
ALTER TABLE "users" ADD CONSTRAINT "users_password_hash_argon2id"
    CHECK ("password_hash" LIKE '$argon2id$%');
ALTER TABLE "users" ADD CONSTRAINT "users_display_name_valid"
    CHECK (char_length("display_name") BETWEEN 1 AND 50 AND "display_name" ~ '[^[:space:]]');
ALTER TABLE "users" ADD CONSTRAINT "users_avatar_url_https"
    CHECK ("avatar_url" IS NULL OR ("avatar_url" ~ '^https://[^[:space:]]+$' AND char_length("avatar_url") <= 2048));
ALTER TABLE "users" ADD CONSTRAINT "users_bio_length"
    CHECK ("bio" IS NULL OR char_length("bio") <= 500);
ALTER TABLE "users" ADD CONSTRAINT "users_preferred_currency_format"
    CHECK ("preferred_currency" IS NULL OR "preferred_currency" ~ '^[A-Z]{3}$');
ALTER TABLE "users" ADD CONSTRAINT "users_token_version_non_negative"
    CHECK ("token_version" >= 0);

ALTER TABLE "refresh_tokens" ADD CONSTRAINT "refresh_tokens_token_hash_format"
    CHECK ("token_hash" ~ '^[0-9a-f]{64}$');
ALTER TABLE "refresh_tokens" ADD CONSTRAINT "refresh_tokens_expires_after_creation"
    CHECK ("expires_at" > "created_at");
ALTER TABLE "refresh_tokens" ADD CONSTRAINT "refresh_tokens_not_self_replaced"
    CHECK ("replaced_by_id" IS NULL OR "replaced_by_id" <> "id");

-- Exactly one target per favorite (the API offers cities; countries are prepared).
ALTER TABLE "favorites" ADD CONSTRAINT "favorites_exactly_one_target"
    CHECK (num_nonnulls("city_id", "country_code") = 1);

-- Part 3 — no access for the Supabase Data API roles -------------------------

ALTER TABLE "users" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "refresh_tokens" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "favorites" ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
    api_role text;
BEGIN
    FOREACH api_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = api_role) THEN
            EXECUTE format('REVOKE ALL ON TABLE "users", "refresh_tokens", "favorites" FROM %I', api_role);
        END IF;
    END LOOP;
END
$$;

COMMIT;
