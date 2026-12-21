-- =============================================================================
-- Triply — additive migration: a local food can belong to several cities and regions
--
-- STATUS: PREPARED FOR REVIEW — tested on a disposable local PostgreSQL only.
--
-- Why: local_foods.city_id holds ONE city and (country_code, name) is unique, so a dish known
-- in several provinces (keşkek) cannot be modelled, and a district city (Nazilli) cannot show
-- the dishes of its province (Aydın). This table links a dish to any number of cities.
--
-- Meaning of covers_region:
--   * false — the dish is a speciality of that city only.
--   * true  — the dish belongs to the city's whole region: every catalog city with the SAME
--             country_code and the SAME non-null admin_region as the linked city shows it
--             (in Türkiye admin_region is the province, from GeoNames admin1). A link with
--             covers_region = true must point at a city whose admin_region is not null; the
--             seed checks this, together with "the city lies in the dish's country", as it
--             already does for local_foods.city_id.
--
-- Data: the existing single-city links (local_foods.city_id) are copied as covers_region =
-- false. ON CONFLICT DO NOTHING keeps the copy free of duplicates and safe to run again.
--
-- Safety: additive only. One new table, its index and foreign keys. local_foods and every
-- other existing table, column and row stay unchanged (local_foods.city_id is kept).
--
-- Rollback (no data outside this table is lost):
--   DROP TABLE "local_food_places";
-- =============================================================================

BEGIN;

-- Part 1 — table, index, foreign keys --------------------------------------------
-- CreateTable
CREATE TABLE "local_food_places" (
    "food_id" UUID NOT NULL,
    "city_id" UUID NOT NULL,
    "covers_region" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "local_food_places_pkey" PRIMARY KEY ("food_id","city_id")
);

-- CreateIndex
CREATE INDEX "local_food_places_city_id_idx" ON "local_food_places"("city_id");

-- AddForeignKey
ALTER TABLE "local_food_places" ADD CONSTRAINT "local_food_places_food_id_fkey" FOREIGN KEY ("food_id") REFERENCES "local_foods"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "local_food_places" ADD CONSTRAINT "local_food_places_city_id_fkey" FOREIGN KEY ("city_id") REFERENCES "cities"("id") ON DELETE CASCADE ON UPDATE CASCADE;

COMMENT ON COLUMN "local_food_places"."covers_region" IS
    'true: every city with the same country_code and non-null admin_region as city_id shows the dish; false: this city only';


-- Part 2 — copy the existing single-city links -----------------------------------

INSERT INTO "local_food_places" ("food_id", "city_id", "covers_region")
SELECT DISTINCT "id", "city_id", false
FROM "local_foods"
WHERE "city_id" IS NOT NULL
ON CONFLICT ("food_id", "city_id") DO NOTHING;

-- Part 3 — no access for the Supabase Data API roles -------------------------

ALTER TABLE "local_food_places" ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
    api_role text;
BEGIN
    FOREACH api_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = api_role) THEN
            EXECUTE format('REVOKE ALL ON TABLE "local_food_places" FROM %I', api_role);
        END IF;
    END LOOP;
END
$$;

COMMIT;
