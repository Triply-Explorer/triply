# TRIPLY — Database Architecture

| | |
|---|---|
| **Status** | Proposal for team review. `countries` and `cities` are **implemented** in `prisma/schema.prisma` with a reviewable, **unapplied** initial migration (Stage 7, §4.2, §12.1). All other tables are design only. |
| **Database** | PostgreSQL on Supabase (Frankfurt), accessed only by the Express backend |
| **ORM** | Prisma ORM 7.10.1 with `@prisma/adapter-pg` |
| **Related documents** | [erd.md](erd.md) · [api-contract.md](api-contract.md) · [backend-roadmap.md](backend-roadmap.md) |

---

## Contents

1. [Domain analysis](#1-domain-analysis)
2. [Review of the proposed 19 tables](#2-review-of-the-proposed-19-tables)
3. [Conventions](#3-conventions)
4. [Table specifications](#4-table-specifications)
5. [Key design decisions](#5-key-design-decisions)
6. [Preventing inconsistent and cross-trip data](#6-preventing-inconsistent-and-cross-trip-data)
7. [Authorization and privacy](#7-authorization-and-privacy)
8. [Normalization (3NF) evaluation](#8-normalization-3nf-evaluation)
9. [Database-enforced vs application-enforced rules](#9-database-enforced-vs-application-enforced-rules)
10. [PostgreSQL and Prisma 7 compatibility](#10-postgresql-and-prisma-7-compatibility)
11. [PostGIS evaluation](#11-postgis-evaluation)
12. [Migration strategy](#12-migration-strategy)

---

## 1. Domain analysis

TRIPLY is split into six domains. Each domain owns its tables; other domains refer to
them only through foreign keys and API calls.

| Domain | Responsibility | Tables |
|---|---|---|
| **Identity & Access** | Accounts, login sessions, refresh-token rotation | `users`, `refresh_tokens` |
| **Destination Catalog** | Read-mostly reference data: countries, cities, places, guides | `countries`, `cities`, `city_images`, `places`, `local_foods` |
| **Trip Planning** | Trips, their cities, days, ordered stops, photos and notes | `trips`, `trip_cities`, `trip_days`, `trip_stops`, `stop_photos` |
| **Collaboration & Sharing** | Members, invitations, public read-only links | `trip_members`, `trip_invitations`, `trip_share_links` |
| **Expenses** | Per-trip spending in multiple currencies | `expenses` |
| **Personal Travel Profile** | Favorites, digital passport, scratch map statistics | `favorites`, `country_visits` |

Several features need **no tables at all**: they are computed or fetched on demand.

| Feature | How it works without a table |
|---|---|
| Local time | Computed from `cities.timezone` (IANA name, e.g. `Europe/Istanbul`) |
| Weather | Fetched from a weather API and cached in memory for a short time |
| Route optimization | Computed by a service; the result is saved by reordering `trip_stops.position` |
| PDF export | Generated on request from existing trip data |
| Guest mode | Public catalog endpoints + browser-side draft (see §5.17) |
| Visited-country statistics | `COUNT` / `GROUP BY` queries over `country_visits` |

### 1.1 Feature classification

| Category | Features | Data impact |
|---|---|---|
| **Required MVP** (course requirements) | Authentication & authorization · multi-day, multi-city trips · day-by-day itinerary · map place search · collaborators & invitations · photos and notes on stops · public sharing via link · PDF export · full CRUD · REST JSON API | `users`, `refresh_tokens`, `countries`, `cities`, `places`, `trips`, `trip_cities`, `trip_days`, `trip_stops`, `stop_photos`, `trip_members`, `trip_invitations`, `trip_share_links` (13 tables) |
| **Planned TRIPLY enhancements** | 3D globe · country/city exploration · destination guides · local time & weather · attractions & restaurants · local foods · guest mode · favorites · route optimization · expenses · digital passport, stamps, scratch map, statistics | `city_images`, `local_foods`, `favorites`, `expenses`, `country_visits` (5 tables) |
| **Optional future** | Surprise Me · Travel Wrapped · digital postcards · packing lists · KML export | **No tables now.** Surprise Me, Wrapped and KML can be built from existing data; postcards and packing lists get tables only if they are actually scheduled. |

> **Note:** the 3D globe and the Explore page are frontend features. On the backend they
> only need the catalog tables and endpoints, which is why the catalog is implemented first.

---

## 2. Review of the proposed 19 tables

The proposal is a solid starting point. After review, **18 tables** are recommended.
One table is removed, none are added, and several are reshaped.

| Proposed table | Decision | Reason |
|---|---|---|
| `users` | **Keep** | — |
| `refresh_tokens` | **Keep** | Needed for secure, revocable sessions (hashed tokens, rotation). |
| `favorites` | **Keep, reshaped** | One table with *exactly one* target (country, city or place), enforced by a CHECK constraint. Avoids an untyped "polymorphic" `target_type` + `target_id` pair, which cannot have real foreign keys. |
| `countries` | **Keep, reshaped** | Primary key is the ISO 3166-1 alpha-2 code (`TR`) instead of a UUID (§5.1). |
| `cities` | **Keep** | Gets a public `slug`, a `timezone`, its own `continent` and a normalized `search_name`. |
| `places` | **Keep, reshaped** | Doubles as the curated guide content *and* the cache of external map results, with provenance columns (§5.19). |
| `city_images` | **Keep** | Image galleries need ordering and license attribution, which a single URL column cannot hold. |
| `local_foods` | **Keep** | Dishes are not places; they belong to a country and optionally a city. |
| `trips` | **Keep** | Holds the single owner (§5.10). |
| `trip_cities` | **Keep, reshaped** | An *ordered* list of city visits. The same city may appear more than once. |
| `trip_days` | **Keep** | Stores `day_number` only; the calendar date is derived from the trip start date. |
| `trip_stops` | **Keep, extended** | Supports catalog places *and* custom stops; carries the stop **notes**. |
| `stop_photos` | **Keep** | Stores a storage path, never the image bytes. |
| `expenses` | **Keep** | Exact `NUMERIC` amounts, ISO currency code, private flag. |
| `trip_members` | **Keep, reshaped** | Collaborators only (`EDITOR`, `VIEWER`); the owner lives in `trips.owner_id`. |
| `trip_invitations` | **Keep** | Hashed token, expiry, explicit status. |
| `trip_share_links` | **Keep** | Supports several revocable, optionally expiring links per trip. |
| `country_visits` | **Keep** | One row per user and country. |
| `passport_stamps` | **Remove — merged into `country_visits`** | A stamp *is* a visited country. Two tables would hold the same fact twice and could disagree (a stamp without a visit, or duplicate stamps). The stamp graphic is derived from the country code and visit date. |

### 2.1 Entities considered and rejected

| Candidate | Why it is not needed |
|---|---|
| `continents` / `country_continents` | Seven fixed values → a PostgreSQL enum. Transcontinental countries are handled by a per-city continent (§5.3). |
| `stop_notes` | One `notes` column on `trip_stops` meets the requirement. A separate table only pays off if notes need per-author history (decision D4). |
| `guest_sessions` / anonymous users | Guests only browse public data; drafts stay in the browser (§5.17). |
| `weather_cache`, `exchange_rates` | Short-lived external data; an in-memory cache is enough at this scale. |
| `route_optimizations` | The result of optimization *is* the new stop order. |
| `pdf_exports` | PDFs are generated on request. |
| `user_settings`, `notifications`, `audit_logs` | No requirement for them. |

---

## 3. Conventions

| Topic | Convention |
|---|---|
| Naming | Tables: plural `snake_case`. Columns: `snake_case`. Prisma models: singular `PascalCase` mapped with `@@map` / `@map`. JSON API: `camelCase`. |
| Primary keys | `uuid` with default `gen_random_uuid()` (built into PostgreSQL 13+). Exception: `countries.code` (§5.1). Pure link tables use a composite primary key. |
| Public identifiers | Cities use a URL-friendly, immutable `slug` (`izmir`, `new-york`). UUIDs are never needed by the frontend for catalog data. |
| Timestamps | `timestamptz`, stored in UTC. `created_at` defaults to `now()`; `updated_at` is maintained by Prisma `@updatedAt`. |
| Calendar data | Trip dates are `date` (no time zone); stop times are `time` (local wall-clock time) — see §5.5. |
| Coordinates | `double precision` latitude/longitude with range CHECKs (no PostGIS in the MVP, §11). |
| Money | `numeric(15,3)` + ISO 4217 `char(3)` currency. **Never floating point** (§5.15). |
| Text limits | Enforced with `CHECK (char_length(...) ...)` on user-entered text, plus Zod validation in the API. |
| Enums | PostgreSQL enums for small, stable value sets (generated by Prisma). |
| Delete rules | Owned children → `CASCADE`. Shared reference data → `RESTRICT`. Optional references → `SET NULL`. |
| Update rules | UUID keys never change → `NO ACTION`. Country codes may in theory change → `ON UPDATE CASCADE` for `country_code` foreign keys. |

### 3.1 Enum types

| Enum | Values |
|---|---|
| `continent` | `AFRICA`, `ANTARCTICA`, `ASIA`, `EUROPE`, `NORTH_AMERICA`, `OCEANIA`, `SOUTH_AMERICA` |
| `place_category` | `ATTRACTION`, `MUSEUM`, `PARK`, `RESTAURANT`, `CAFE`, `NIGHTLIFE`, `SHOPPING`, `OTHER` |
| `data_source` | `TRIPLY` (curated by the team), `OPENSTREETMAP`, `GEONAMES`, `WIKIDATA` |
| `trip_member_role` | `EDITOR`, `VIEWER` |
| `invitation_status` | `PENDING`, `ACCEPTED`, `DECLINED`, `REVOKED` *(expiry is derived from `expires_at`, not stored)* |
| `expense_category` | `ACCOMMODATION`, `TRANSPORT`, `FOOD`, `ACTIVITIES`, `SHOPPING`, `OTHER` |
| `visit_source` | `MANUAL`, `TRIP` |

---

## 4. Table specifications

Legend: **PK** primary key · **FK** foreign key · **UQ** unique · **NN** NOT NULL.
"Custom SQL" marks constraints that Prisma's schema language cannot express (§10.2).

### 4.1 Identity & Access

#### `users`

Registered accounts. Guests have no row here.

| Column | Type | Null | Default | Constraints |
|---|---|---|---|---|
| `id` | `uuid` | NN | `gen_random_uuid()` | **PK** |
| `email` | `text` | NN | — | **UQ**; CHECK `email = lower(email)`; CHECK length ≤ 254 |
| `password_hash` | `text` | NN | — | Argon2id PHC string; CHECK starts with `$argon2id$` |
| `display_name` | `text` | NN | — | CHECK length 1–50, not blank |
| `avatar_url` | `text` | NULL | — | CHECK `https://…`, length ≤ 2048 (uploads to storage: later, §5.16) |
| `bio` | `text` | NULL | — | CHECK length ≤ 500 |
| `home_country_code` | `char(2)` | NULL | — | **FK** → `countries.code` ON UPDATE CASCADE ON DELETE SET NULL |
| `preferred_currency` | `char(3)` | NULL | — | CHECK `^[A-Z]{3}$` (ISO 4217, validated by the API) |
| `token_version` | `int` | NN | `0` | Incremented on password change / logout-all; access tokens carry it |
| `password_changed_at` | `timestamptz` | NULL | — | |
| `created_at` | `timestamptz` | NN | `now()` | |
| `updated_at` | `timestamptz` | NN | `now()` | Prisma `@updatedAt` |

- **Indexes:** unique index on `email` (used by login).
- **Why lowercase email in a CHECK?** It makes the unique constraint case-insensitive
  without the `citext` extension. The API lowercases and trims before saving.

#### `refresh_tokens`

Long-lived login sessions. Only a SHA-256 hash of the token is stored, so a database
leak does not leak usable tokens.

| Column | Type | Null | Default | Constraints |
|---|---|---|---|---|
| `id` | `uuid` | NN | `gen_random_uuid()` | **PK** |
| `user_id` | `uuid` | NN | — | **FK** → `users.id` ON DELETE CASCADE |
| `family_id` | `uuid` | NN | — | All tokens rotated from one login; reuse revokes the family |
| `token_hash` | `text` | NN | — | **UQ**; CHECK `^[0-9a-f]{64}$` (hex SHA-256) |
| `expires_at` | `timestamptz` | NN | — | CHECK `expires_at > created_at` |
| `revoked_at` | `timestamptz` | NULL | — | Set on logout or rotation |
| `replaced_by_id` | `uuid` | NULL | — | **FK** → `refresh_tokens.id` ON DELETE SET NULL (rotation chain) |
| `created_at` | `timestamptz` | NN | `now()` | |

- **Indexes:** `(user_id)`, `(family_id)`, `(expires_at)` for the clean-up job; `replaced_by_id` unique.
- **Cardinality:** `users` 1 — 0..N `refresh_tokens`.
- **Reuse detection:** if a token that already has `replaced_by_id` is presented again,
  every token of its `family_id` is revoked (application rule, `auth.service.ts`).
- Implemented in migration `20261214120000_auth_profiles_favorites`.

### 4.2 Destination Catalog

#### `countries`

> **Implemented (Stage 7)** in `prisma/schema.prisma` (model `Country`) and the unapplied
> migration `prisma/migrations/20261212120000_init_destination_catalog` (§12.1).

Reference list of countries (about 250 rows, seeded later from mledoze/countries + GeoNames,
see data-sourcing-strategy.md).

| Column | Prisma field | Type | Null | Default | Constraints |
|---|---|---|---|---|---|
| `code` | `code` | `char(2)` | NN | — | **PK**; CHECK `countries_code_format`: `code ~ '^[A-Z]{2}$'` |
| `iso3` | `iso3` | `char(3)` | NULL | — | **UQ**; CHECK `countries_iso3_format`: NULL or `~ '^[A-Z]{3}$'` |
| `name` | `name` | `text` | NN | — | **UQ**; English display name stored exactly as shown (`Türkiye`); CHECK not blank |
| `search_name` | `searchName` | `text` | NN | — | `normalizeSearchText(name)` (§5.20); CHECK not blank |
| `created_at` | `createdAt` | `timestamptz(6)` | NN | `now()` | |
| `updated_at` | `updatedAt` | `timestamptz(6)` | NN | `now()` | Maintained by Prisma `@updatedAt`; the default keeps raw SQL inserts valid |

- **Indexes:** PK on `code`; unique indexes on `iso3` and `name`. No search index (about 250
  rows are scanned instantly).
- **Cardinality:** `countries` 1 — 0..N `cities` (later also `local_foods`, `country_visits`,
  `favorites`).
- **Deferred columns** (each will be added by the migration of the feature that needs it):
  `continent` (primary continent for `GET /countries?continent=`, D11), `currency_code`
  (currency conversion), `description` (country guide). They were left out of the first
  migration because no Stage 7 requirement uses them; adding a nullable column later is a
  cheap, non-destructive migration.

#### `cities`

> **Implemented (Stage 7)** as model `City`. The public API exposes `slug` as
> `Destination.id`.

| Column | Prisma field | Type | Null | Default | Constraints |
|---|---|---|---|---|---|
| `id` | `id` | `uuid` | NN | `gen_random_uuid()` | **PK** |
| `slug` | `slug` | `text` | NN | — | **UQ**; CHECK `cities_slug_format`: `~ '^[a-z0-9]+(-[a-z0-9]+)*$'` and `char_length <= 100`; immutable (§5.2) |
| `country_code` | `countryCode` | `char(2)` | NN | — | **FK** → `countries.code` **ON DELETE RESTRICT** ON UPDATE CASCADE |
| `name` | `name` | `text` | NN | — | Display name exactly as shown (`Izmir`); **not unique**; CHECK not blank |
| `local_name` | `localName` | `text` | NULL | — | Native spelling (`İzmir`, `東京`); CHECK NULL or not blank |
| `admin_region` | `adminRegion` | `text` | NULL | — | State/province (`Texas`); CHECK NULL or not blank |
| `search_name` | `searchName` | `text` | NN | — | `buildCitySearchName(name, localName)` (§5.20); CHECK not blank |
| `continent` | `continent` | enum `continent` | NN | — | Continent of the *city's location* (§5.3) |
| `latitude` | `latitude` | `double precision` | NN | — | CHECK `cities_latitude_range`: `BETWEEN -90 AND 90` (also rejects NaN) |
| `longitude` | `longitude` | `double precision` | NN | — | CHECK `cities_longitude_range`: `BETWEEN -180 AND 180` |
| `timezone` | `timezone` | `text` | NN | — | IANA zone (`Europe/Istanbul`); CHECK not blank; validity checked in the application |
| `description` | `description` | `text` | NULL | — | Optional curated text; CHECK NULL or not blank (see the DTO mapping in api-contract §6.1) |
| `geonames_id` | `geonamesId` | `integer` | NULL | — | **UQ**; CHECK `cities_geonames_id_positive`: `> 0` |
| `wikidata_id` | `wikidataId` | `text` | NULL | — | **UQ**; CHECK `cities_wikidata_id_format`: `~ '^Q[1-9][0-9]*$'` |
| `created_at` | `createdAt` | `timestamptz(6)` | NN | `now()` | |
| `updated_at` | `updatedAt` | `timestamptz(6)` | NN | `now()` | Maintained by Prisma `@updatedAt` |

- **Indexes:** PK `id`; unique `slug`, `geonames_id`, `wikidata_id` (PostgreSQL allows many
  NULLs in a unique index, so cities without external IDs do not clash); `(country_code)` for
  the foreign key, the country filter and `hasDestinations`; `(continent)` for the continent
  filter.
- **Not indexed yet:** `search_name`. Search is a substring match (`LIKE '%…%'`), which a
  B-tree index cannot serve. With a few thousand rows a sequential scan is fast; a `pg_trgm` GIN
  index is added when the catalog grows (§10.3). `name` has no index and no unique constraint,
  so identically named cities are allowed.
- **Why these extra columns** (beyond the Stage 7 minimum): `local_name` keeps the native
  spelling searchable without changing the display name and lets non-Latin names be found;
  `admin_region` is needed to display and disambiguate same-named cities ("Paris, Texas") and is
  an input of the slug policy.
- **Deferred:** `population`, `is_featured` (Explore ordering and the `featured` filter, added
  with the import/seed work) and `UNIQUE (id, country_code)` (target of the composite foreign
  key from `local_foods`, added with that table).
- **Cardinality:** `cities` 1 — 0..N `places`, `city_images`, `local_foods`, `trip_cities`
  (future tables).

#### Rules enforced by the database vs. the application

| Rule | Where | Why |
|---|---|---|
| Key formats (`code`, `iso3`, `slug`, `wikidata_id`, `geonames_id > 0`) | **Database** CHECK + application | Cheap, stable, must never be violated by any writer (seed scripts, SQL console) |
| Coordinate ranges, non-blank names | **Database** CHECK + Zod | Same |
| Country exists, cannot be deleted while it has cities | **Database** FK (RESTRICT) | Referential integrity |
| Unique slug / GeoNames ID / Wikidata ID | **Database** UNIQUE | Race-free deduplication |
| `search_name` equals the normalized name | **Application** (`buildCitySearchName`) | The Unicode normalization is not available as an immutable SQL function |
| Slug generation and immutability | **Application** (`generateCitySlug`) | Needs knowledge of existing slugs and the collision policy |
| IANA time-zone validity | **Application** (`Intl`) | The zone list changes with tzdata releases; a CHECK would go stale |
| Description length, user-facing messages | **Application** (Zod) | Presentation rules may change without a migration |

#### `city_images`

Ordered, attributed image gallery for destination guides.

| Column | Type | Null | Default | Constraints |
|---|---|---|---|---|
| `id` | `uuid` | NN | `gen_random_uuid()` | **PK** |
| `city_id` | `uuid` | NN | — | **FK** → `cities.id` ON DELETE CASCADE |
| `url` | `text` | NN | — | CHECK `url LIKE 'https://%'` |
| `alt_text` | `text` | NN | — | Accessibility text |
| `attribution` | `text` | NULL | — | Author / credit line |
| `license` | `text` | NULL | — | e.g. `CC BY-SA 4.0` |
| `source_url` | `text` | NULL | — | Page where the license is documented |
| `position` | `smallint` | NN | `0` | CHECK `>= 0`; **UQ** `(city_id, position)` |
| `created_at` | `timestamptz` | NN | `now()` | |

#### `places`

Attractions, restaurants and other points of interest. One table serves two purposes:

1. **Curated guide content** (`source = 'TRIPLY'`), shown on destination pages.
2. **Cached external search results**, saved when a user adds a searched place to a trip.

| Column | Type | Null | Default | Constraints |
|---|---|---|---|---|
| `id` | `uuid` | NN | `gen_random_uuid()` | **PK** |
| `city_id` | `uuid` | NULL | — | **FK** → `cities.id` ON DELETE RESTRICT. NULL when a searched place lies outside the catalog cities |
| `name` | `text` | NN | — | |
| `category` | `place_category` | NN | `'OTHER'` | |
| `description` | `text` | NULL | — | |
| `address` | `text` | NULL | — | |
| `latitude` | `double precision` | NN | — | Range CHECK |
| `longitude` | `double precision` | NN | — | Range CHECK |
| `source` | `data_source` | NN | `'TRIPLY'` | Provenance |
| `external_id` | `text` | NULL | — | Provider's ID (e.g. `node/123456`) |
| `fetched_at` | `timestamptz` | NULL | — | When external data was last refreshed |
| `created_at` | `timestamptz` | NN | `now()` | |
| `updated_at` | `timestamptz` | NN | `now()` | |

- **Unique:** `(source, external_id)` — the same external place is cached only once.
  (PostgreSQL treats NULLs as distinct, so curated rows without an external ID do not clash.)
- **CHECK:** `source = 'TRIPLY' OR external_id IS NOT NULL`.
- **Indexes:** `(city_id, category)` for guide pages.
- **Delete rule:** places referenced by stops cannot be deleted (`RESTRICT` from `trip_stops`).

#### `local_foods`

> **Implemented (migration `20261216120000_local_foods_passport`)** with two deliberate
> differences: `city_id` has a plain foreign key to `cities(id)` (the composite key would need a
> new unique index on `cities`; the seed checks the country instead), and `source_url` (L5 of
> data-sourcing-strategy) exists already. Seed: `prisma/seed-data/local-foods.json`.

Traditional dishes for destination guides (e.g. *boyoz* in Izmir, *baklava* in Türkiye).

| Column | Type | Null | Default | Constraints |
|---|---|---|---|---|
| `id` | `uuid` | NN | `gen_random_uuid()` | **PK** |
| `country_code` | `char(2)` | NN | — | **FK** → `countries.code` ON UPDATE CASCADE ON DELETE CASCADE |
| `city_id` | `uuid` | NULL | — | Regional speciality. **Composite FK** `(city_id, country_code)` → `cities(id, country_code)` ON DELETE CASCADE |
| `name` | `text` | NN | — | **UQ** `(country_code, name)` |
| `description` | `text` | NN | `''` | |
| `image_url` | `text` | NULL | — | |
| `image_attribution` | `text` | NULL | — | |
| `created_at` | `timestamptz` | NN | `now()` | |
| `updated_at` | `timestamptz` | NN | `now()` | |

- The composite foreign key guarantees that a food's city is **in the same country** as the food.
- **Indexes:** `(city_id)`.

### 4.3 Trip Planning

#### `trips`

| Column | Type | Null | Default | Constraints |
|---|---|---|---|---|
| `id` | `uuid` | NN | `gen_random_uuid()` | **PK** |
| `owner_id` | `uuid` | NN | — | **FK** → `users.id` ON DELETE CASCADE |
| `title` | `text` | NN | — | CHECK length 1–100 |
| `description` | `text` | NULL | — | CHECK length ≤ 2000 |
| `start_date` | `date` | NULL | — | Both dates NULL (undecided) or both set |
| `end_date` | `date` | NULL | — | CHECK `end_date >= start_date` |
| `default_currency` | `char(3)` | NULL | — | Pre-selected currency for new expenses |
| `created_at` | `timestamptz` | NN | `now()` | |
| `updated_at` | `timestamptz` | NN | `now()` | |

- **CHECK:** `(start_date IS NULL) = (end_date IS NULL)`.
- **Indexes:** `(owner_id)`.
- **Cardinality:** `users` 1 — 0..N `trips`; `trips` 1 — 0..N `trip_cities`, `trip_days`,
  `trip_members`, `trip_invitations`, `trip_share_links`, `expenses`.

> **Implemented first step (migration `20261215120000_trips`):** `trips` (owner column
> `user_id`, `name` 1–120, `start_date`/`end_date` with CHECK `end_date >= start_date`,
> `cover_image_url` https or NULL, index `(user_id, start_date, id)`) and
> `trip_destinations` (`trip_id` ON DELETE CASCADE, `city_id` ON DELETE RESTRICT,
> **UNIQUE (trip_id, city_id)**, ordered by `(created_at, id)`), as agreed in the 13 December
> backend task sheet for My Trips / Plan a Trip / Add to Trip. Unlike the `trip_cities` design
> below, a city appears at most once per trip and there is no `position`; days and stops
> come later and can extend or replace `trip_destinations` with an additive migration.
> RLS is on and the Supabase Data API roles have no privileges, like the other user tables.

#### `trip_cities`

The ordered city route of a trip, e.g. *Istanbul → Cappadocia → Izmir → Istanbul*.

| Column | Type | Null | Default | Constraints |
|---|---|---|---|---|
| `id` | `uuid` | NN | `gen_random_uuid()` | **PK** |
| `trip_id` | `uuid` | NN | — | **FK** → `trips.id` ON DELETE CASCADE |
| `city_id` | `uuid` | NN | — | **FK** → `cities.id` ON DELETE RESTRICT |
| `position` | `smallint` | NN | — | CHECK `>= 0`; **UQ** `(trip_id, position)` |
| `arrival_date` | `date` | NULL | — | |
| `departure_date` | `date` | NULL | — | CHECK `departure_date >= arrival_date` |
| `created_at` | `timestamptz` | NN | `now()` | |

- **No** unique constraint on `(trip_id, city_id)` — a trip may visit the same city twice.
- **Indexes:** `(city_id)` (for "how many trips include this city").

#### `trip_days`

| Column | Type | Null | Default | Constraints |
|---|---|---|---|---|
| `id` | `uuid` | NN | `gen_random_uuid()` | **PK** |
| `trip_id` | `uuid` | NN | — | **FK** → `trips.id` ON DELETE CASCADE |
| `day_number` | `smallint` | NN | — | CHECK `>= 1`; **UQ** `(trip_id, day_number)` |
| `title` | `text` | NULL | — | e.g. "Old town walking day"; CHECK length ≤ 100 |

- **Extra unique key:** `UNIQUE (id, trip_id)` — target of the composite FK from `trip_stops`.
- The **date is not stored**: `date = trips.start_date + (day_number - 1)` (§8).

#### `trip_stops`

One planned activity on a day. A stop is either a **catalog place** (`place_id` set) or
a **custom stop** (title and optional coordinates entered by the user).

| Column | Type | Null | Default | Constraints |
|---|---|---|---|---|
| `id` | `uuid` | NN | `gen_random_uuid()` | **PK** |
| `trip_id` | `uuid` | NN | — | Consistency anchor (§6) |
| `day_id` | `uuid` | NN | — | **Composite FK** `(day_id, trip_id)` → `trip_days(id, trip_id)` ON DELETE CASCADE |
| `position` | `smallint` | NN | — | CHECK `>= 0`; **UQ** `(day_id, position)` |
| `place_id` | `uuid` | NULL | — | **FK** → `places.id` ON DELETE RESTRICT |
| `title` | `text` | NN | — | CHECK length 1–120 (defaults to the place name, editable) |
| `latitude` | `double precision` | NULL | — | Custom stops only; range CHECK |
| `longitude` | `double precision` | NULL | — | Custom stops only; range CHECK |
| `address` | `text` | NULL | — | Custom stops only |
| `start_time` | `time` | NULL | — | Local wall-clock time (§5.5) |
| `duration_minutes` | `integer` | NULL | — | CHECK `BETWEEN 1 AND 1440` |
| `notes` | `text` | NULL | — | CHECK length ≤ 5000 (**course requirement: notes on stops**) |
| `created_by` | `uuid` | NULL | — | **FK** → `users.id` ON DELETE SET NULL |
| `created_at` | `timestamptz` | NN | `now()` | |
| `updated_at` | `timestamptz` | NN | `now()` | |

- **CHECK** coordinates come as a pair: `(latitude IS NULL) = (longitude IS NULL)`.
- **CHECK** place stops do not duplicate the place's location:
  `place_id IS NULL OR (latitude IS NULL AND address IS NULL)`.
- **Extra unique key:** `UNIQUE (id, trip_id)` — target of the composite FK from `expenses`.
- **Indexes:** `(trip_id)`, `(place_id)`; `(day_id, position)` is covered by the unique key.

#### `stop_photos`

Photo metadata. The image itself lives in object storage (§5.16).

| Column | Type | Null | Default | Constraints |
|---|---|---|---|---|
| `id` | `uuid` | NN | `gen_random_uuid()` | **PK** |
| `stop_id` | `uuid` | NN | — | **FK** → `trip_stops.id` ON DELETE CASCADE |
| `uploaded_by` | `uuid` | NN | — | **FK** → `users.id` ON DELETE CASCADE |
| `storage_path` | `text` | NN | — | **UQ**; e.g. `trips/{tripId}/stops/{stopId}/{photoId}.webp` |
| `content_type` | `text` | NN | — | CHECK `IN ('image/jpeg','image/png','image/webp')` |
| `size_bytes` | `integer` | NN | — | CHECK `BETWEEN 1 AND 10485760` (10 MB) |
| `caption` | `text` | NULL | — | CHECK length ≤ 300 |
| `created_at` | `timestamptz` | NN | `now()` | |

- **Indexes:** `(stop_id)`.

### 4.4 Collaboration & Sharing

#### `trip_members`

Collaborators of a trip. **The owner is not stored here** (§5.10).

| Column | Type | Null | Default | Constraints |
|---|---|---|---|---|
| `trip_id` | `uuid` | NN | — | **PK** part; **FK** → `trips.id` ON DELETE CASCADE |
| `user_id` | `uuid` | NN | — | **PK** part; **FK** → `users.id` ON DELETE CASCADE |
| `role` | `trip_member_role` | NN | `'VIEWER'` | Least privilege by default |
| `joined_at` | `timestamptz` | NN | `now()` | |

- **PK** `(trip_id, user_id)` prevents duplicate memberships.
- **Indexes:** `(user_id)` for "trips shared with me".
- **Cardinality:** `trips` M — N `users` through this table.

#### `trip_invitations`

| Column | Type | Null | Default | Constraints |
|---|---|---|---|---|
| `id` | `uuid` | NN | `gen_random_uuid()` | **PK** |
| `trip_id` | `uuid` | NN | — | **FK** → `trips.id` ON DELETE CASCADE |
| `email` | `text` | NN | — | CHECK `email = lower(email)` |
| `role` | `trip_member_role` | NN | `'VIEWER'` | Role granted on acceptance |
| `token_hash` | `text` | NN | — | **UQ** (SHA-256 of the invitation token) |
| `status` | `invitation_status` | NN | `'PENDING'` | |
| `invited_by` | `uuid` | NN | — | **FK** → `users.id` ON DELETE CASCADE |
| `accepted_by` | `uuid` | NULL | — | **FK** → `users.id` ON DELETE SET NULL |
| `expires_at` | `timestamptz` | NN | — | CHECK `expires_at > created_at` |
| `responded_at` | `timestamptz` | NULL | — | |
| `created_at` | `timestamptz` | NN | `now()` | |

- **CHECK** `(status = 'PENDING') = (responded_at IS NULL)`.
- **CHECK** `accepted_by IS NULL OR status = 'ACCEPTED'`.
- **Partial unique index (custom SQL):** `UNIQUE (trip_id, email) WHERE status = 'PENDING'`
  — at most one open invitation per person and trip.
- **Indexes:** `(trip_id)`; `(email) WHERE status = 'PENDING'` for "my invitations".

#### `trip_share_links`

Public, read-only access to an itinerary by link.

| Column | Type | Null | Default | Constraints |
|---|---|---|---|---|
| `id` | `uuid` | NN | `gen_random_uuid()` | **PK** |
| `trip_id` | `uuid` | NN | — | **FK** → `trips.id` ON DELETE CASCADE |
| `token_hash` | `text` | NN | — | **UQ** |
| `created_by` | `uuid` | NULL | — | **FK** → `users.id` ON DELETE SET NULL |
| `expires_at` | `timestamptz` | NULL | — | NULL = no expiry |
| `revoked_at` | `timestamptz` | NULL | — | Set when the owner revokes the link |
| `created_at` | `timestamptz` | NN | `now()` | |

- A link is **active** when `revoked_at IS NULL AND (expires_at IS NULL OR expires_at > now())`.
- **Indexes:** `(trip_id)`.

### 4.5 Expenses

#### `expenses`

| Column | Type | Null | Default | Constraints |
|---|---|---|---|---|
| `id` | `uuid` | NN | `gen_random_uuid()` | **PK** |
| `trip_id` | `uuid` | NN | — | **FK** → `trips.id` ON DELETE CASCADE |
| `stop_id` | `uuid` | NULL | — | **Composite FK** `(stop_id, trip_id)` → `trip_stops(id, trip_id)` ON DELETE SET NULL (`stop_id`) — custom SQL |
| `created_by` | `uuid` | NN | — | **FK** → `users.id` ON DELETE CASCADE |
| `category` | `expense_category` | NN | `'OTHER'` | |
| `description` | `text` | NN | — | CHECK length 1–200 |
| `amount` | `numeric(15,3)` | NN | — | CHECK `amount > 0` |
| `currency` | `char(3)` | NN | — | CHECK `~ '^[A-Z]{3}$'` (ISO 4217) |
| `spent_on` | `date` | NULL | — | |
| `is_private` | `boolean` | NN | `false` | Visible only to `created_by` |
| `created_at` | `timestamptz` | NN | `now()` | |
| `updated_at` | `timestamptz` | NN | `now()` | |

- **Indexes:** `(trip_id, spent_on)`, `(created_by)`, `(stop_id)`.

### 4.6 Personal Travel Profile

#### `favorites`

| Column | Type | Null | Default | Constraints |
|---|---|---|---|---|
| `id` | `uuid` | NN | `gen_random_uuid()` | **PK** |
| `user_id` | `uuid` | NN | — | **FK** → `users.id` ON DELETE CASCADE |
| `country_code` | `char(2)` | NULL | — | **FK** → `countries.code` ON UPDATE CASCADE ON DELETE CASCADE |
| `city_id` | `uuid` | NULL | — | **FK** → `cities.id` ON DELETE CASCADE |
| `place_id` | `uuid` | NULL | — | **FK** → `places.id` ON DELETE CASCADE |
| `created_at` | `timestamptz` | NN | `now()` | |

- **CHECK (custom SQL):** `num_nonnulls(country_code, city_id, place_id) = 1` — exactly one target.
- **Implemented** (migration `20261214120000_auth_profiles_favorites`) without `place_id`, which
  is added with the `places` table: CHECK `num_nonnulls(city_id, country_code) = 1`. The API
  offers city favorites (`/favorites/:slug`).
- **Unique:** `(user_id, country_code)`, `(user_id, city_id)`, `(user_id, place_id)` —
  no duplicate favorites. Rows where the column is NULL never conflict, so plain unique
  constraints are enough (no partial indexes needed).

#### `country_visits`

> **Implemented (migration `20261216120000_local_foods_passport`)** as designed, plus CHECKs
> `country_visits_trip_matches_source` (only a `TRIP` stamp names a trip) and
> `country_visits_first_visited_on_range` (not before 1900). "Not in the future" is checked by
> the API, because a CHECK must not depend on the current date.

The digital passport. **One row = one visited country = one stamp.**

| Column | Type | Null | Default | Constraints |
|---|---|---|---|---|
| `user_id` | `uuid` | NN | — | **PK** part; **FK** → `users.id` ON DELETE CASCADE |
| `country_code` | `char(2)` | NN | — | **PK** part; **FK** → `countries.code` ON UPDATE CASCADE ON DELETE RESTRICT |
| `first_visited_on` | `date` | NULL | — | Date printed on the stamp |
| `source` | `visit_source` | NN | `'MANUAL'` | Marked by hand or derived from a trip |
| `trip_id` | `uuid` | NULL | — | **FK** → `trips.id` ON DELETE SET NULL |
| `created_at` | `timestamptz` | NN | `now()` | |

- **PK** `(user_id, country_code)` makes duplicate stamps impossible.

### 4.7 Itinerary, collaboration and sharing (implemented)

> Migration `20261218120000_itinerary_collaboration`. A simpler version of §4.3/§4.4, chosen for
> the course scope. All new tables: RLS on, `anon`/`authenticated` revoked.

| Table | Key columns | Notes |
|---|---|---|
| `trip_destinations` (+ column) | `position int NOT NULL DEFAULT 0` CHECK ≥ 0 | Filled from `(created_at, id)` for existing rows; index `(trip_id, position)` |
| `trip_stops` | `trip_id` FK CASCADE · `trip_destination_id` FK → `trip_destinations` SET NULL · `day_number` 1–366 · `position` ≥ 0 · `name` 1–120 trimmed · `note` ≤ 2000 · `start_time` `HH:MM` · `address` ≤ 300 · `latitude`/`longitude` both or none | No `trip_days` table: the API derives days from the trip dates. The API checks that the city link belongs to the same trip. |
| `trip_stop_photos` | `stop_id` FK CASCADE · `trip_id` FK CASCADE · `uploaded_by` FK → users SET NULL · `content_type` ∈ jpeg/png/webp · `byte_size` 1–3 MB = `octet_length(data)` · `data bytea` | Stored in PostgreSQL instead of Supabase Storage (no bucket or service key); 6 per stop (API) |
| `trip_members` | PK `(trip_id, user_id)` · `role trip_role` (`EDITOR`, `VIEWER`) | The owner stays `trips.user_id` and is never a member row |
| `trip_invitations` | `email` lower/trimmed · `role` · `invited_by` FK CASCADE · `status invitation_status` (`PENDING`, `ACCEPTED`, `DECLINED`, `REVOKED`) · `responded_at` NULL ⇔ PENDING | Partial unique `(trip_id, email) WHERE status = 'PENDING'` |
| `trip_share_links` | `token_hash` = SHA-256 hex, unique · `revoked_at` | Partial unique `(trip_id) WHERE revoked_at IS NULL`: one active link per trip |

Permission matrix and endpoints: [api-contract.md §7.8](api-contract.md). Every write locks the
trip row (`SELECT … FOR UPDATE`) first, so positions and the "one pending invitation" rule are
never raced.

---

## 5. Key design decisions

### 5.1 UUID internal identifiers and public slugs

- All user-generated rows use **UUID** keys: they are not guessable, can be generated
  anywhere and reveal nothing about row counts.
- Cities additionally have an immutable **slug** (`izmir`, `new-york`). The API exposes the
  slug as `Destination.id`, which keeps the existing frontend contract unchanged.
- **Countries** use the ISO 3166-1 alpha-2 code as the primary key. The code is already
  a stable, globally unique identifier, it is what the frontend's `countryCode` contains,
  and it makes foreign keys readable (`country_code = 'TR'`). A UUID would add a column
  and a join without benefit.
- Slugs never change after publication (bookmarked URLs would break). A rename changes
  `name`, not `slug`.

### 5.2 Cities with identical names

Names are **not** unique; `slug` is. Disambiguation rules for the seed script:

**Implemented (Stage 7)** in `src/utils/slug.ts` (`generateCitySlug`, `citySlugCandidates`).

1. **Existing slug wins.** A city that already has a slug keeps it, even after a rename.
2. **Curated slug.** The seed may give an explicit slug (the 12 frontend IDs; non-Latin names).
   It must be valid and free, otherwise generation fails loudly.
3. **Generated candidates**, first free one wins. Cities are processed in a stable order
   (`compareSlugPriority`: population desc, GeoNames ID asc, name), so the best-known city
   gets the short slug:

| # | Candidate | Example |
|---|---|---|
| 1 | `name` | `paris` (Paris, France) |
| 2 | `name-country` | `paris-us`, `valencia-ve` |
| 3 | `name-adminRegion-country` (only with an admin region that differs from the name) | `paris-texas-us` |
| 4 | `name-geonamesId` (only with a GeoNames ID) | `paris-<geonamesId>` |

4. **No usable Latin name** (`東京`, `Москва` without an English name): `city-<geonamesId>`, or a
   curated slug. Without either, generation throws; an empty slug is never produced.
5. **No random suffixes.** If every candidate is taken, generation throws and a curated slug
   must be supplied.

Slugs are lowercase ASCII (`[a-z0-9]` and single hyphens, max 100 characters). Turkish
letters and accents are transliterated (`İzmir → izmir`, `Łódź → lodz`), apostrophes are dropped
(`Xi'an → xian`). `admin_region` and `country_code` are returned by the API so the UI can show
"Paris, Texas, United States". The 12 existing frontend slugs (`FRONTEND_DESTINATION_SLUGS`) are
seeded **unchanged**, before any import.

### 5.3 Countries spanning multiple continents

The frontend's `Destination.continent` is a single value **per destination**, so the
continent is stored where it is actually a single fact:

- `cities.continent` — the continent where the city is located (Istanbul → `EUROPE`,
  Izmir → `ASIA`). This drives `Destination.continent`.
- `countries.continent` — the country's *primary* continent, used only for filtering the
  country list (Türkiye → `ASIA`, Russia → `EUROPE`, Egypt → `AFRICA`).

A many-to-many `country_continents` table was rejected: it adds a table and joins to
solve a display question that a per-city value answers more precisely.

### 5.4 Trips visiting the same city more than once

`trip_cities` has **no** unique constraint on `(trip_id, city_id)`. Each visit is its own
row with its own `position` and dates (e.g. Istanbul at the start *and* end of a trip).

### 5.5 Time zones and international travel

| Data | Type | Meaning |
|---|---|---|
| `trips.start_date`, `end_date`, `trip_cities.*_date`, `expenses.spent_on` | `date` | A calendar date as the traveller experiences it. No time zone. |
| `trip_stops.start_time` | `time` | **Local wall-clock time** at the stop's location ("museum opens 09:00"). |
| `created_at`, `expires_at`, `revoked_at` … | `timestamptz` | An exact instant, stored in UTC. |
| `cities.timezone` | IANA name | Used to show the current local time and to convert times when needed. |

Why not store stop times as `timestamptz`? A plan says "dinner at 20:00 in Tokyo". If the
trip dates move, or the viewer is in another time zone, the plan must still say 20:00.
Local date + local time + the place's time zone is the correct model for itineraries;
`timestamptz` is correct for events that happened at an exact moment (logins, uploads).

### 5.6 Multiple cities on the same day

Stops belong to a **day**, not to a city. A day can contain stops in Istanbul in the
morning and Bursa in the evening. The city of a stop comes from its place (`places.city_id`)
or, for custom stops, from its coordinates. `trip_cities` describes the overall route;
it does not constrain which stops can appear on which day.

### 5.7 Ordered cities, days and stops

| Level | Order column | Uniqueness |
|---|---|---|
| Cities in a trip | `trip_cities.position` | `UNIQUE (trip_id, position)` |
| Days in a trip | `trip_days.day_number` | `UNIQUE (trip_id, day_number)` |
| Stops in a day | `trip_stops.position` | `UNIQUE (day_id, position)` |

Positions are dense integers (0, 1, 2 …). Reordering is done by a single endpoint that
receives the complete new order and rewrites positions in **one transaction**. Because
the unique constraint is checked per row, the transaction first moves the affected rows
to temporary negative positions, then writes the final values. (A `DEFERRABLE` unique
constraint would also work but needs custom SQL that Prisma cannot model.)

### 5.8 Custom stops without external place IDs

`place_id` is optional. Custom stops ("Hotel check-in", "Picnic by the river") store a
title and optional coordinates/address directly on the stop. They are **not** inserted
into `places`, so private user entries never appear in the public catalog.

### 5.9 Route optimization and manual ordering

Both use the same column: `trip_stops.position` (and `trip_cities.position`).

1. `POST …/optimize` computes a suggested order (nearest-neighbour heuristic over
   coordinates for a day's stops — fine for the small numbers involved) and **returns it
   without saving**.
2. The user reviews it; applying it calls the normal reorder endpoint.

No extra table is needed and manual ordering always remains possible. Stops without
coordinates keep their relative position.

### 5.10 Trip ownership and collaborator permissions

- `trips.owner_id` (NOT NULL) is the **single source of truth for ownership**. The database
  therefore guarantees exactly one owner per trip.
- `trip_members` holds collaborators with `EDITOR` or `VIEWER`. The `OWNER` role is
  deliberately not part of the enum, so "two owners" cannot be represented.
- Ownership transfer = update `owner_id` + move the old owner into `trip_members`, in one transaction.

Permission matrix: see §7.

### 5.11 Invitation expiration and acceptance

1. The owner invites an e-mail address with a role. The API creates a random 256-bit token,
   stores only its **hash**, and returns the invitation link once.
2. `expires_at` defaults to 7 days. "Expired" is **computed** (`expires_at <= now()`),
   so no background job is needed to flip statuses.
3. Acceptance runs in one transaction: lock the invitation row (`SELECT … FOR UPDATE`),
   check `PENDING`, not expired and that the signed-in user's e-mail matches, insert into
   `trip_members` (ignore if already a member), set `ACCEPTED`, `accepted_by`, `responded_at`.
4. The owner can revoke a pending invitation (`REVOKED`).

### 5.12 Revocable public sharing links

- The token (256 random bits, URL-safe) is shown **once**; only its hash is stored, like
  passwords and refresh tokens.
- Revocation sets `revoked_at`; the row is kept for history. A trip can have several links
  (e.g. one for family, one posted publicly) that are revoked independently.
- Shared views are **read-only** and exclude expenses, member e-mails and internal IDs (§7).

### 5.13 Private expenses and multi-currency amounts

- `is_private = true` → only the creator sees the expense; it is excluded from shared
  totals. Shared expenses are visible to all trip members, never to public links.
- Each expense stores its **original currency**. Totals are returned **per currency**
  (`{ "EUR": "120.50", "TRY": "3400.00" }`) in the MVP. Converting into one currency needs
  exchange rates and is a planned enhancement (it would add a nullable
  `exchange_rate numeric(18,8)` captured at entry time).

### 5.14 Expense splitting

Not required and not designed. `created_by` records who entered (and paid) the expense.

### 5.15 Money is never floating point

`0.1 + 0.2 ≠ 0.3` in binary floating point. Amounts use `numeric(15,3)`:
three decimals cover every common ISO 4217 currency (JPY 0, EUR 2, KWD/BHD/TND 3).
Prisma maps it to `Prisma.Decimal`; the API sends amounts as **strings** (`"125.50"`)
so JavaScript never converts them to floats. Integer "minor units" were considered but
need a per-currency exponent table and overflow `integer` for currencies such as IDR.

### 5.16 Photo storage references

- Images are stored in a **private Supabase Storage bucket**, not in PostgreSQL.
- The database stores the object **path** (not a URL). The API returns short-lived
  signed URLs, so links cannot be shared beyond their expiry.
- Upload flow: API checks permission → validates type/size → uploads → inserts the row.
  Deleting a photo (or a cascade) must also delete the storage object; a periodic
  clean-up job removes orphaned objects (database cascades cannot reach storage).

### 5.17 Guest access without unnecessary accounts

- Guests use the **public catalog endpoints** only (destinations, countries, places,
  weather). No `users` row, no anonymous session table.
- A guest's draft trip lives in the browser (`localStorage`). After sign-up, the frontend
  submits it through the normal create-trip endpoints. This keeps the database free of
  abandoned anonymous data.

### 5.18 Duplicate favorites and duplicate stamps

- Favorites: unique `(user_id, city_id)`, `(user_id, place_id)`, `(user_id, country_code)`.
  The API uses "create if not exists" semantics and returns `200` for an existing favorite.
- Stamps: `country_visits` primary key `(user_id, country_code)`. Marking a country twice,
  or completing two trips to Italy, cannot create a second stamp; the earlier
  `first_visited_on` is kept.

### 5.19 External API data provenance and caching

| Data | Source (recommended) | Stored? | Provenance columns |
|---|---|---|---|
| Countries | ISO 3166 data set (e.g. REST Countries export) | Yes — seed | — (reference data) |
| Cities | GeoNames (CC BY 4.0) + hand-written descriptions | Yes — seed | `geonames_id` |
| Places | Curated by the team + OpenStreetMap search (ODbL) | Yes — when curated or added to a trip | `source`, `external_id`, `fetched_at` |
| City images | Wikimedia Commons / Unsplash | URL + attribution | `attribution`, `license`, `source_url` |
| Weather | Open-Meteo (no API key) | **No** — in-memory cache (~15 min) | — |

**Licensing matters for caching.** Google Places only allows storing `place_id`; most
other fields may not be cached. OpenStreetMap-based providers allow storage with
attribution ("© OpenStreetMap contributors"). Because TRIPLY saves places into trips,
an **OpenStreetMap-based provider is recommended** (decision D7).

### 5.20 Search normalization (Turkish characters, accents, whitespace)

**Implemented (Stage 7)** in `src/utils/searchNormalization.ts` (`normalizeSearchText`,
`buildCitySearchName`, `matchesSearchText`), separate from slug generation.

The backend applies **exactly the same function** to the query and to the stored
`search_name`. Stored display names (`name`, `local_name`) are never modified.

1. Turkish letters explicitly: `İ → i`, `I → i`, `ı → i` (generic lower-casing gets them wrong).
2. Unicode NFKD, then remove **only** the Latin/Greek/Cyrillic accent block
   (U+0300–U+036F): `é → e`, `ü → u`, `ş → s`, `ç → c`, `ά → α`.
3. Lower-case; fold letters NFKD does not split: `ß → ss`, `æ → ae`, `œ → oe`, `ø → o`,
   `ł → l`, `đ/ð → d`, `þ → th`, `ħ → h`.
4. Recompose with NFC, collapse every whitespace run (tabs, NBSP, …) to one space, trim.

| Input | `search_name` |
|---|---|
| `İzmir`, `IZMIR` | `izmir` |
| `İstanbul`, `Istanbul` | `istanbul` |
| `Türkiye` | `turkiye` |
| `São Paulo` | `sao paulo` |
| `München` / `Zürich` / `Çeşme` | `munchen` / `zurich` / `cesme` |
| `  New   York ` | `new york` |
| `東京`, `서울`, `القاهرة`, `दिल्ली` | unchanged (non-Latin text is **kept**, not erased) |

Marks of other scripts (Devanagari vowel signs, Arabic harakat, Japanese dakuten) carry
meaning and are kept. `cities.search_name` is `buildCitySearchName(name, localName)`, e.g.
`Tokyo` + `東京` → `tokyo 東京`, so both spellings find the city; identical parts are
stored once (`Izmir` + `İzmir` → `izmir`).

`search_name` is computed by the application on insert/update (it cannot be a generated
column because the function is not an immutable SQL function).
Search is a substring match on `cities.search_name` **or** the joined
`countries.search_name`. For thousands of cities a sequential scan is fast; when the
catalog grows, a `pg_trgm` GIN index on `search_name` makes `LIKE '%…%'` fast (§10.3).
The function and its test cases (`tests/searchNormalization.test.ts`) should be **shared
with Person 1** so both sides always agree.

---

## 6. Preventing inconsistent and cross-trip data

The most dangerous bug in a collaborative planner is a row that points into **another
user's trip** (for example, an expense of trip A linked to a stop of trip B). The schema
prevents this with **composite foreign keys**, so it is impossible even if the API has a bug.

| Relationship | Risk | Database guard |
|---|---|---|
| Stop → Day | Stop placed on a day of another trip | `trip_stops (day_id, trip_id)` → `trip_days (id, trip_id)` |
| Expense → Stop | Expense linked to another trip's stop | `expenses (stop_id, trip_id)` → `trip_stops (id, trip_id)` |
| Local food → City | Food's city in a different country | `local_foods (city_id, country_code)` → `cities (id, country_code)` |
| Favorite target | Favorite pointing to nothing or to two things | `CHECK num_nonnulls(...) = 1` |
| Stop location | Place stop with contradicting coordinates | `CHECK place_id IS NULL OR latitude IS NULL` |

How it works: `trip_days` declares `UNIQUE (id, trip_id)`. A stop must reference a day
**and** repeat that day's `trip_id`; a mismatching pair simply does not exist in
`trip_days`, so the insert fails. Moving a stop to another day of the *same* trip works;
moving it to another trip is rejected.

The `trip_id` column on `trip_stops` is technically derivable from the day. It is kept on
purpose as a *consistency anchor*: it cannot disagree with the day (the composite FK
guarantees it), and it makes "all stops of this trip" a single indexed lookup.

Rules that cannot be expressed as foreign keys are listed in §9.

---

## 7. Authorization and privacy

The Supabase Data API is disabled, so **the Express backend is the only database client**.
All authorization happens in the API layer; Prisma connects with a role that bypasses
Row Level Security. `users`, `refresh_tokens` and `favorites` have RLS enabled with no
policies, and every privilege of the Supabase roles `anon` and `authenticated` on them is
revoked in their migration, so they stay closed even if the Data API is re-enabled. The
backend connects as the table owner, which RLS does not restrict.

### 7.1 Permission matrix

| Action | Owner | Editor | Viewer | Share-link visitor | Guest |
|---|:---:|:---:|:---:|:---:|:---:|
| Browse catalog (destinations, places) | ✅ | ✅ | ✅ | ✅ | ✅ |
| View trip, days, stops, notes, photos | ✅ | ✅ | ✅ | ✅ read-only | ❌ |
| Create / edit / reorder cities, days, stops, notes, photos | ✅ | ✅ | ❌ | ❌ | ❌ |
| View shared (non-private) expenses | ✅ | ✅ | ✅ | ❌ | ❌ |
| Create expenses | ✅ | ✅ | ❌ | ❌ | ❌ |
| View / edit own private expenses | ✅ | ✅ | — | ❌ | ❌ |
| Edit trip title/dates, delete trip | ✅ | ❌ | ❌ | ❌ | ❌ |
| Invite, change roles, remove members | ✅ | ❌ | ❌ | ❌ | ❌ |
| Create / revoke share links | ✅ | ❌ | ❌ | ❌ | ❌ |
| Leave trip | — | ✅ | ✅ | — | — |
| Export PDF | ✅ | ✅ | ✅ | ✅ | ❌ |

### 7.2 Privacy rules

- Users who are not members get **404 Not Found** (not 403) for a trip, so trip IDs
  cannot be probed.
- Public share views never include: expenses, member e-mail addresses, user IDs,
  invitation data or storage paths.
- Passwords, refresh tokens, invitation tokens and share tokens are stored **only as hashes**.
- Account deletion cascades to the user's trips, memberships, favorites, visits,
  uploaded photos and private data (storage objects are removed by the application).
- Database errors are logged in sanitized form only (already implemented).

---

## 8. Normalization (3NF) evaluation

**Result: the schema is in Third Normal Form**, with three documented, controlled exceptions.

| Normal form | How it is met |
|---|---|
| **1NF** | All columns are atomic. No arrays, no comma-separated lists, no JSONB. Repeating data (images, stops, members) lives in child tables. |
| **2NF** | Tables with composite keys (`trip_members`, `country_visits`) have no column that depends on only part of the key (`role` depends on the *pair* trip + user). |
| **3NF** | Non-key columns depend only on the key. Examples of facts deliberately **not** stored: the date of a trip day (derived from `start_date + day_number`), a country's name on a city (joined), expense totals, visit counts, "expired" invitation status. |

| Controlled exception | Why it is acceptable |
|---|---|
| `cities.search_name`, `countries.search_name` (derived from names) | Pre-computed search key, written by one application function on every insert/update. Required for consistent Turkish/accent-insensitive search and indexing. |
| `trip_stops.trip_id` (derivable from `day_id`) | Guarded by a composite FK, so it can never disagree; enables cross-trip protection for expenses. |
| `cities.continent` vs `countries.continent` | Not actually redundant: for transcontinental countries the two differ. For other countries they coincide by fact, not by dependency. |

No JSONB columns are used: every attribute is queried, validated or constrained
individually, which a relational column does better.

---

## 9. Database-enforced vs application-enforced rules

### 9.1 Enforced by PostgreSQL

| Rule | Mechanism |
|---|---|
| Unique e-mail, slug, country code, tokens | `UNIQUE` |
| No duplicate members, favorites, stamps | Composite PK / `UNIQUE` |
| No cross-trip stop/day/expense links | Composite foreign keys (§6) |
| Exactly one owner per trip | `trips.owner_id NOT NULL` + no `OWNER` member role |
| Favorites target exactly one entity | `CHECK num_nonnulls(...) = 1` |
| Valid ranges (coordinates, positive amounts, durations, sizes, text lengths) | `CHECK` |
| Valid formats (slug, ISO codes, lowercase e-mail) | `CHECK` with regular expressions |
| Consistent dates (`end >= start`, both or neither) | `CHECK` |
| One pending invitation per e-mail and trip | Partial unique index |
| Unique order positions | `UNIQUE (parent, position)` |
| Owned data removed with its parent | `ON DELETE CASCADE` |
| Referenced catalog data cannot be deleted | `ON DELETE RESTRICT` |

### 9.2 Enforced by the application (service layer)

| Rule | Reason it is not in the database |
|---|---|
| Who may read/write a trip (§7.1) | Depends on the authenticated user — API concern |
| Owner is not also listed in `trip_members` | Cross-table check; would need a trigger |
| `day_number` ≤ trip length when dates are set | Cross-table check; trip dates may change |
| Trip-city dates lie within trip dates | Cross-table check |
| Invitation not expired / e-mail matches on acceptance | Uses `now()` and the signed-in user |
| Share link active (`revoked_at`, `expires_at`) | Evaluated at request time |
| Private expenses visible only to their creator | Authorization rule |
| Expense creator is a trip member | Membership can change after creation |
| Valid IANA time zone, valid ISO currency code | Long external lists; validated with Zod/`Intl` |
| Search normalization of `search_name` | Must match the frontend algorithm exactly |
| Storage object deleted with its `stop_photos` row | Storage is outside the database |
| Reordering keeps positions dense (0..n-1) | Done in one transaction by the reorder endpoint |
| Maximum trip length / stops per day | Product limits, easy to change |

---

## 10. PostgreSQL and Prisma 7 compatibility

### 10.1 Supported directly by the Prisma schema

| Feature | Prisma 7 |
|---|---|
| UUID keys with DB default | `@id @default(dbgenerated("gen_random_uuid()")) @db.Uuid` |
| `char(2)` country PK | `@id @db.Char(2)` |
| Composite primary keys | `@@id([tripId, userId])` |
| Composite unique keys | `@@unique([id, tripId])` |
| **Composite foreign keys** | `@relation(fields: [dayId, tripId], references: [id, tripId])` |
| Enums | `enum` blocks → PostgreSQL enum types |
| `numeric(15,3)` | `Decimal @db.Decimal(15, 3)` |
| `date`, `time`, `timestamptz` | `@db.Date`, `@db.Time`, `@db.Timestamptz` |
| Delete/update rules | `onDelete: Cascade / Restrict / SetNull`, `onUpdate: Cascade` |
| Indexes | `@@index([...])` |
| Table/column names | `@@map("trip_stops")`, `@map("trip_id")` |

### 10.2 Requires custom SQL in a migration

Prisma's schema language cannot express these. They are appended by hand to the
generated migration SQL (`prisma migrate dev --create-only`, edit, then apply).

| Object | Example |
|---|---|
| All `CHECK` constraints | `ALTER TABLE expenses ADD CONSTRAINT expenses_amount_positive CHECK (amount > 0);` |
| Partial unique index | `CREATE UNIQUE INDEX trip_invitations_one_pending ON trip_invitations (trip_id, email) WHERE status = 'PENDING';` |
| Column-list `SET NULL` on a composite FK (PostgreSQL 15+) | `FOREIGN KEY (stop_id, trip_id) REFERENCES trip_stops (id, trip_id) ON DELETE SET NULL (stop_id)` |
| Trigram index (later) | `CREATE INDEX cities_search_trgm ON cities USING gin (search_name gin_trgm_ops);` |

**Important caveats**

- Without the column list, `ON DELETE SET NULL` on `(stop_id, trip_id)` would try to set
  `trip_id` to NULL too and fail. Prisma would generate exactly that, so this FK must be
  rewritten in custom SQL (and the Prisma relation declared with `onDelete: NoAction`
  to keep schema and database aligned).
- After adding custom objects, run `prisma migrate diff` to confirm Prisma does not try to
  drop or recreate them in the next migration. Keep a list of custom objects in the
  migration's comments.
- Prisma returns `Decimal` objects for `numeric`; convert to strings in DTOs.

### 10.3 Indexing strategy

1. **Every foreign key gets an index** (PostgreSQL does not create them automatically).
   Composite unique keys that start with the FK column count as that index.
2. **Unique constraints double as indexes** (`slug`, `email`, `token_hash` lookups).
3. **List queries** get indexes matching their filter + sort: `(trip_id, spent_on)`,
   `(city_id, category)`, `(country_code)`.
4. **Search**: start without special indexes; add `pg_trgm` GIN on `search_name` when the
   city catalog exceeds a few thousand rows.
5. Do not add speculative indexes — each one slows writes and uses storage on the
   Supabase Free tier (500 MB database limit).

### 10.4 Pooling and migrations on Supabase

- Runtime queries use the **transaction pooler** (`DATABASE_URL`); prepared statements are
  not named by the adapter, so this works (already verified).
- Migrations use the **session pooler** (`DIRECT_URL`), configured in `prisma.config.ts`.
- Runtime pool (`src/config/database.ts`, all values overridable via env):

  | Setting | Env | Default | Why |
  |---|---|---|---|
  | Max connections | `DB_POOL_MAX` | 5 | The Free-tier pooler limit is shared by every instance |
  | Connection timeout | `DB_CONNECTION_TIMEOUT_MS` | 15 000 | Covers a full TCP + TLS + pooler-auth handshake, including latency spikes |
  | Idle timeout | `DB_IDLE_TIMEOUT_MS` | 120 000 | Short pauses reuse a warm connection instead of reconnecting |
  | Query timeout | `DB_QUERY_TIMEOUT_MS` | 10 000 | A dead socket fails fast instead of hanging |
  | TCP keepalive | `DB_KEEPALIVE`, `DB_KEEPALIVE_INITIAL_DELAY_MS` | on, 10 000 | Keeps idle sockets alive through NATs and detects dead peers |

  With the former values (connection timeout 5 s, idle timeout 30 s), every pause longer than
  30 s emptied the pool, so the next request had to open a new connection within 5 s. A latency
  spike then failed with `pg`'s plain `Connection terminated due to connection timeout` error.
  That error has no code, so `/health/db` answered 503 but other routes answered 500.
  `isDatabaseError` now recognises these `pg` messages (exact match) and maps them to
  `503 DATABASE_UNAVAILABLE`, which the frontend may retry for GET requests. The backend does
  not retry. TLS verification is unchanged.

---

## 11. PostGIS evaluation

**PostGIS is not needed for the MVP.**

| Need | MVP solution without PostGIS |
|---|---|
| Show cities/places on the globe | Return latitude/longitude |
| Places of a city | `WHERE city_id = …` (relationship, not geometry) |
| Distance between stops (route optimization) | Haversine formula in TypeScript over ≤ 20 stops |
| "Places near me" (simple) | Bounding-box filter on latitude/longitude |

**When to add it:** radius/nearest-neighbour search over many thousands of places,
polygons (country borders for the scratch map computed in the database), or routing
along geometry.

**How to add it later without breaking anything:**

1. Enable the `postgis` extension in a dedicated migration.
2. Add a generated column, e.g.
   `location geography(Point, 4326) GENERATED ALWAYS AS (ST_SetSRID(ST_MakePoint(longitude, latitude), 4326)::geography) STORED`.
3. Add a GiST index on `location`.
4. Declare the column in Prisma as `Unsupported("geography(Point, 4326)")?` and query it
   with `$queryRaw`.

Latitude/longitude remain the source of truth, so existing code keeps working.

> Scratch-map country shapes are drawn by the frontend from a static GeoJSON/TopoJSON
> file; the database only needs the list of visited country codes.

---

## 12. Migration strategy

**No migrations are run in this stage.** The recommended process for the next stages:

1. **One migration per domain**, in roadmap order: catalog (`countries`, `cities`) →
   identity → trip planning → collaboration → enhancements. Small migrations are easier
   to review and to present.
2. **Generate, review, then apply:**
   - `prisma migrate dev --create-only --name <name>` generates SQL without applying it.
     This requires a *shadow database*: use a local PostgreSQL instance or a second, empty
     Supabase project, configured as `shadowDatabaseUrl` in `prisma.config.ts`. Never point
     the shadow database at the real project.
   - Append the custom SQL from §10.2 to the generated file.
   - Review the SQL as a team.
   - Apply with `prisma migrate deploy` (uses `DIRECT_URL`, session pooler).
3. **Never use `prisma db push`** on the shared Supabase database: it bypasses migration
   history and can drop data.
4. **Commit `prisma/migrations/`** to Git. Migrations are append-only: never edit one that
   has been applied; fix forward with a new migration.
5. **Seed data** via an idempotent seed script (`upsert` by `code` / `slug`), registered in
   `prisma.config.ts` (`migrations.seed`). The first seed contains all countries and the
   12 frontend cities with **identical slugs**.
6. **Backups:** Supabase Free has no point-in-time recovery. Take a manual `pg_dump`
   (schema + data) before each migration on the shared database.

> **Stage 7 note:** no shadow database is available, so the first migration was generated
> **offline** with `prisma migrate diff --from-empty --to-schema prisma/schema.prisma --script`
> instead of `migrate dev --create-only`. This needs no database connection.

### 12.1 Reviewing and applying the initial catalog migration

File: `prisma/migrations/20261212120000_init_destination_catalog/migration.sql`
(+ `prisma/migrations/migration_lock.toml`). **Status: validated on a disposable local
PostgreSQL 17 database (Stage 8, §12.2); not applied to Supabase.**

**Review checklist**

1. Part 1 is byte-for-byte the Prisma output except the removed
   `CREATE SCHEMA IF NOT EXISTS "public";` line (Supabase owns `public`). Regenerate and compare:
   `npx prisma migrate diff --from-empty --to-schema prisma/schema.prisma --script`.
2. Part 2 contains only `ADD CONSTRAINT … CHECK` on the two new tables; the CHECK patterns
   match `src/utils/slug.ts` (`SLUG_PATTERN`, `MAX_SLUG_LENGTH = 100`).
3. No `DROP`, `TRUNCATE`, `DELETE FROM`, `UPDATE … SET`, `RENAME`, `GRANT`, schema or extension
   statements. This is also asserted by `tests/migration.test.ts`.
4. The file is wrapped in one explicit `BEGIN; … COMMIT;`. Stage 8 showed that
   `prisma migrate deploy` (Prisma 7.10.1, PostgreSQL 17) does **not** roll back a failed
   migration by itself: every statement before the failing one stayed applied. With the
   wrapper, a failure leaves no catalog object behind.
5. Confirm in the Supabase dashboard (Table Editor, `public` schema) that no `countries`,
   `cities` table or `continent` type exists yet. If one exists, stop: `CREATE` would fail.

**Applying (a later stage, after team approval)**

1. Take a `pg_dump` backup (§12 step 6).
2. Run `npx prisma migrate status`, then `npx prisma migrate deploy` (uses `DIRECT_URL`, the
   session pooler). `deploy` only applies pending migration files; it never resets.
3. **Never run `prisma migrate dev`** against the shared Supabase database: on drift it offers to
   **reset** the database. `db push` is also forbidden (§12 step 3).
4. Verify with a read-only query in the Supabase SQL editor:
   `SELECT conrelid::regclass, conname, contype FROM pg_constraint WHERE conrelid IN ('countries'::regclass, 'cities'::regclass);`
   It should list 4 + 11 CHECK constraints (`c`), the keys and the foreign key.

**If `migrate deploy` fails:** thanks to the transaction, no catalog object is created, but
Prisma records the migration as failed and blocks further deploys (error P3009). Its message
then only says "current transaction is aborted".
1. Check in the dashboard that no `countries`, `cities` or `continent` object exists.
2. Reproduce the original error by running the migration against a disposable local
   database (§12.2).
3. Fix the cause.
4. Run `npx prisma migrate resolve --rolled-back 20261212120000_init_destination_catalog`.
5. Deploy again.

This recovery path was exercised locally in Stage 8.

**Later migrations:** Prisma does not model CHECK constraints. In Stage 8, a diff from the
migrated local database to `schema.prisma`
(`prisma migrate diff --from-config-datasource --to-schema …`) was **empty**: Prisma 7.10.1
ignores the existing CHECKs and does not generate statements to drop them. Still review every
new generated migration for `DROP CONSTRAINT` on the names in Part 2. Re-run §12.2 after each
migration.

### 12.2 Local validation on a disposable PostgreSQL (opt-in)

The migration and the database-enforced rules are checked against a throwaway local
database, never against Supabase.

| File | Role |
|---|---|
| `prisma.integration.config.ts` | Prisma config for the local test DB. It never loads `.env` and never reads `DATABASE_URL` or `DIRECT_URL`. |
| `tests/integration/localTestDatabase.ts` | Guard. It accepts only `TRIPLY_TEST_DATABASE_URL` with a loopback host and a database name containing `test`, different from `DATABASE_URL`/`DIRECT_URL`. Unit-tested in `tests/localTestDatabase.test.ts`. |
| `tests/integration/catalog.db.test.ts` | Constraint suite: valid rows, keys, uniqueness, FK restrict/cascade, CHECKs, Unicode, timestamps, frontend slugs. Each test runs in a rolled-back transaction. |
| `vitest.integration.config.ts` | Runs only `tests/integration/**/*.db.test.ts`. `npm test` excludes this folder. |

```bash
# 1. A disposable container: loopback only, no volume, fresh name each time.
docker run -d --name triply-pgtest-<unique> -p 127.0.0.1:<free-port>:5432 \
  --tmpfs /var/lib/postgresql/data \
  -e POSTGRES_USER=triply_local -e POSTGRES_PASSWORD=<throwaway> \
  -e POSTGRES_DB=triply_catalog_test postgres:17-alpine
# 2. Point the suite at it (shell variable only, never in .env).
export TRIPLY_TEST_DATABASE_URL=postgresql://triply_local:<throwaway>@127.0.0.1:<free-port>/triply_catalog_test
# 3. Migrate and test.
npm run db:test:deploy
npx prisma migrate status --config prisma.integration.config.ts
npm run test:db
# 4. Remove only this container.
docker rm -f triply-pgtest-<unique>
```

> **Time zone:** the test database must use `TimeZone = UTC`, like Supabase (the Docker image
> above does). With a local server in another zone (e.g. a Windows install set to
> `Europe/Istanbul`) the driver reads `timestamptz` values shifted by the UTC offset, and
> `auth.db.test.ts` fails on its `updatedAt` comparison. Fix:
> `ALTER DATABASE <test db> SET timezone TO 'UTC';`. The trip endpoints format dates and
> instants in SQL and are not affected.

**Stage 8 results (PostgreSQL 17.11):**
- `migrate deploy` applied the migration.
- `migrate status` reported "up to date", and a second `deploy` found no pending migration.
- The catalog contains:
  - 2 tables and 1 enum
  - 15 CHECK constraints, 2 primary keys and 1 foreign key
  - 9 indexes
  - only the `plpgsql` extension
- The drift diff was empty.
- The integration suite passed 94/94.

**Known database-level limitation:** "not blank" uses the POSIX class `[:space:]`.
- ASCII whitespace and U+3000 count as blank.
- U+00A0 (no-break space) and U+200B (zero-width space) do **not** count as blank.
- Non-ASCII behaviour depends on the server's libc locale.

The planned write validation (Zod, seed/import) must therefore:
- trim with JavaScript `\s`, which covers U+00A0 but not U+200B;
- reject zero-width characters explicitly.
