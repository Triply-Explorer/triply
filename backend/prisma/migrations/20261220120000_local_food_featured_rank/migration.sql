-- =============================================================================
-- Triply — additive migration: a city's famous dishes and products come first
--
-- STATUS: PREPARED FOR REVIEW — not applied to Supabase.
--
-- Why: GET /destinations/:slug/foods lists a city's dishes by scope and then by name, so
-- Aydın shows "Aydın Yuvarlaması" before "Aydın İnciri", the fig the province is known for.
-- The rank belongs to the link between a dish and a city (local_food_places), not to the
-- dish: the same dish can be the first thing of one city and an ordinary one of another.
--
-- Meaning of featured_rank:
--   * NULL (every existing row) — not featured; the dish keeps the current order
--     (city, region, country, each by name).
--   * 1–99 — featured; 1 is the most famous. Featured dishes are listed first, by rank,
--     in that link's city only: Aydın İnciri ranked for Aydın does not reorder Nazilli
--     (same province); a city is featured through its own link.
--
-- Data: one row is ranked — Aydın İnciri (a registered geographical indication,
-- ci.turkpatent.gov.tr/cografi-isaretler/37933) for Aydın. The UPDATE touches only that
-- existing link, matched by country, dish name and city slug; if it is missing nothing is
-- changed. No row is inserted or deleted.
--
-- Safety: additive. One nullable column and its CHECK; existing rows keep NULL. The API
-- checks that the column exists before using it, so it works before and after this runs.
--
-- Rollback (only the ranks are lost):
--   ALTER TABLE "local_food_places" DROP COLUMN "featured_rank";
-- =============================================================================

BEGIN;

-- Part 1 — column and check -------------------------------------------------------
ALTER TABLE "local_food_places" ADD COLUMN "featured_rank" SMALLINT;

ALTER TABLE "local_food_places"
  ADD CONSTRAINT "local_food_places_featured_rank_check"
  CHECK ("featured_rank" IS NULL OR "featured_rank" BETWEEN 1 AND 99);

-- Part 2 — Aydın İnciri first in Aydın ---------------------------------------------
UPDATE "local_food_places" AS p
SET "featured_rank" = 1
FROM "local_foods" AS f, "cities" AS c
WHERE p."food_id" = f."id"
  AND p."city_id" = c."id"
  AND f."country_code" = 'TR'
  AND f."name" = 'Aydın İnciri'
  AND c."slug" = 'aydin'
  AND p."featured_rank" IS NULL;

COMMIT;
