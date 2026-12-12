# TRIPLY — Data Sourcing and Storage Strategy

| | |
|---|---|
| **Status** | Proposal for team review (Stage 6) — no implementation |
| **Date** | 2026-12-12 |
| **Owner** | Person 2 (backend & database) |
| **Related documents** | [external-api-research.md](external-api-research.md) · [external-api-architecture.md](external-api-architecture.md) · [database-architecture.md](database-architecture.md) · [backend-roadmap.md](backend-roadmap.md) |

---

## Contents

1. [Principles](#1-principles)
2. [Storage classes](#2-storage-classes)
3. [Data ownership matrix](#3-data-ownership-matrix)
4. [Worldwide destination strategy](#4-worldwide-destination-strategy)
5. [Avoiding duplicate records](#5-avoiding-duplicate-records)
6. [Slugs and international names](#6-slugs-and-international-names)
7. [Database impact](#7-database-impact)
8. [Recommended implementation order](#8-recommended-implementation-order)
9. [Risks and practical alternatives](#9-risks-and-practical-alternatives)
10. [Decisions requiring approval](#10-decisions-requiring-approval)

---

## 1. Principles

1. **The database owns identity, the providers own freshness.** Anything that is a foreign key
   target or a public URL (countries, cities, saved places) lives in PostgreSQL. Volatile data
   (weather, rates, nearby search) is fetched and cached.
2. **The license decides whether storage is allowed.** Before anything is stored permanently, the
   provider's storage rule (external-api-research §4) is checked. Data with a 3-day cache limit
   (REST Countries) or a temporary-use rule (Mapbox temporary geocoding, Google Places) is never
   stored.
3. **Import once, not per request.** Bulk reference data comes from **downloadable open
   datasets** in an idempotent seed script, not from runtime APIs.
4. **Store references, not copies, when terms require it.** Unsplash images are hotlinked; we store
   the URL and the credit, never the file.
5. **Every stored external row records its origin**: provider, provider ID and fetch time.

---

## 2. Storage classes

| Class | Meaning | Example |
|---|---|---|
| **P — Permanent (DB)** | Row in PostgreSQL, part of the domain model | `cities`, saved `places` |
| **S — Seed/import** | Loaded by an idempotent script from an open dataset, then permanent | countries, GeoNames cities |
| **D — Dynamic** | Fetched on request from a provider | Wikipedia summary, weather |
| **C — Cached** | In-memory TTL cache in front of a dynamic call (lost on restart) | weather 15 min |
| **L — Computed locally** | Derived by our code, never stored or fetched | local time, flag emoji, optimized order |
| **B — Supabase Storage** | Binary files in a private bucket with signed URLs | user trip photos |
| **R — External reference** | Only a provider ID/URL is stored; content is fetched or hotlinked | Unsplash photo URL, `wikidata_id` |

---

## 3. Data ownership matrix

| Data | Class | Source | TTL / refresh | Storage rule checked | Provenance kept |
|---|---|---|---|---|---|
| Country code, names, ISO3, region, currency | **S** | mledoze/countries (ODbL) | Re-run seed when needed (rarely) | ODbL allows storage with attribution ✅ | Credit in an "About / data sources" page |
| Country primary continent | **S** | GeoNames country info (CC BY) mapped to the `continent` enum, with manual overrides (D11) | Seed | CC BY ✅ (fields ⚠️ U10) | — |
| Country flag (emoji) | **L** | Computed from ISO code | — | — | — |
| Country flag (SVG) | — | Frontend asset package (⚠️ license to verify) or emoji only | — | Flags in mledoze are **not** ODbL | — |
| City name, coordinates, population, IANA time zone, admin region | **S** | GeoNames dump (CC BY 4.0) | Re-import monthly or before demo; upsert by `geonames_id` | CC BY ✅ | `geonames_id` |
| City local time | **L** | `Intl.DateTimeFormat` with `cities.timezone` | — | — | — |
| City short description (featured) | **P** | Written by the team | Manual | Own content | — |
| City overview (long tail) | **D + C** | Wikipedia REST summary via `wikidata_id` | 7 days | CC BY-SA; attribute and link ✅ | `attribution[]` in response |
| Wikidata QID of a city | **R** | Wikidata / Wikipedia `wikibase_item` | Set at import/curation | CC0 ✅ | `wikidata_id` (proposed) |
| Curated city images | **R** (row in `city_images`) | Unsplash via curation script | Re-curate manually | **Hotlink required**; store URL + credit ✅ | provider, external ID, author, links |
| Fallback city image | **D + C** | Wikipedia `originalimage` (Commons) | 7 days | Per-file license ✅ | Commons file page URL |
| Current weather | **D + C** | Open-Meteo | 15 min | ⚠️ storage not stated, so cache only | `attribution[]` |
| Forecast (≤ 16 days) | **D + C** | Open-Meteo | 1 h | as above | `attribution[]` |
| Curated places (guide) | **P** | Team, referencing OSM objects | Manual | ODbL ✅ | `source`, `external_id` |
| Nearby / search places | **D + C** | Geoapify Places | 7 days (memory) | "Cache/store results with no limits" ✅ | provider ref in DTO |
| Place added to a trip | **P** (`places` row) | Copied from the search result | Refresh lazily if `fetched_at` > 90 days | ODbL ✅ | `source`, `external_id`, `fetched_at` |
| Autocomplete results | **C** | Geoapify Autocomplete | 24 h | ✅ | — |
| Local foods | **S/P** | Curated seed with Wikipedia/Wikidata references | Manual | Own text; links for sources | `source_url` (proposed, deferred) |
| Route geometry & duration | **D + C** | Geoapify Routing → OSRM | 1 h | Not persisted | `provider` in DTO |
| Travel-time matrix | **D + C** | Geoapify Route Matrix → OSRM `table` → haversine | 1 h | Not persisted | `matrixSource` |
| Optimized stop order | **L** | Own solver | — | — | Applied via `position` only |
| Exchange rates | **D + C** | Frankfurter | 6 h | "keep them as long as you like" ✅ | `provider`, rate date |
| Converted totals | **L** | Computed from expenses + cached rates | — | Never stored (D10) | Rate date shown |
| User trip photos | **B** | Users | — | Private bucket (D8) | `stop_photos` row |
| Passport stamps | **P** | `country_visits` | — | Own data | `source` (`MANUAL`/`TRIP`) |

### 3.1 Why weather and rates are not stored in tables

They are only meaningful for a short time, they are cheap to fetch, and the quotas are
comfortable (Open-Meteo: under 10,000 calls/day; Frankfurter: no quotas). An in-memory cache
removes repeated calls. A restart (for example a free host waking from sleep) only causes one
extra call per city. A database cache table is **not** needed now (§7.3).

### 3.2 Data freshness

| Data | Freshness rule |
|---|---|
| GeoNames cities | `scripts/import-cities.ts` is idempotent. It updates name, population and time zone of existing rows by `geonames_id` and **never changes slugs**. |
| Saved places | When a saved place is displayed and `fetched_at` is older than 90 days, a background refresh is attempted. A failure keeps the old data. |
| Curated content | Changed only by the team (seed files in Git, reviewable). |

---

## 4. Worldwide destination strategy

### 4.1 Options evaluated

| Option | Pros | Cons | Verdict |
|---|---|---|---|
| A. Keep only manually curated cities | Highest quality | Does not scale: every city needs manual work | ❌ |
| B. Import **all** GeoNames cities (`cities500`, ca 185,000) | Complete | Explore and search fill with villages; many rows nobody opens | ❌ |
| C. Import a **filtered major-city set** from `cities15000` (ca 25,000 rows max) | Instant search, no runtime dependency, stable slugs | Long tail missing | ✅ base layer |
| D. Pure live search, nothing stored | No import | No stable slugs, cannot be a foreign key, depends on a provider per keystroke | ❌ |
| E. **On-demand materialization** of extra cities | Covers the long tail; the database grows only with real usage | Needs a dedupe rule | ✅ long tail |

**Recommendation: three tiers (C + E + curation).**

| Tier | Content | How it enters the DB | Size |
|---|---|---|---|
| **1. Featured** | The 12 existing frontend cities, later about 50–100 | Seed file in Git, curated description, images, foods, places | Small |
| **2. Major cities** | All capitals + cities above a population threshold from `cities15000` | `scripts/import-cities.ts` | Threshold tunable. 💬 A starting point of **≥ 100,000 inhabitants or capital** is proposed; the resulting row count is measured by the script (expected low thousands, unverified) |
| **3. Long tail** | Any other city a user opens or adds to a trip | On-demand materialization (§4.3) | Grows with usage |

**Database growth:** even the whole `cities15000` file (ca 25,000 rows) is small compared with the
500 MB Supabase Free limit. 💬 The estimate is well under 50 MB including indexes. The real
reason for a threshold is **result quality** in Explore and search, not storage.

### 4.2 Countries

All countries are seeded once (about 250 rows) from mledoze/countries + GeoNames. Countries are
reference data and the target of foreign keys, so they must all exist before any city.
`GET /countries?hasDestinations=true` then lists exactly the countries that currently have at
least one row in `cities` (an `EXISTS` subquery, or a count used for `destinationCount`).
This keeps the Explore country filter correct automatically as tiers 2 and 3 grow.

### 4.3 On-demand materialization (tier 3)

```mermaid
flowchart TD
    Q[User searches a city<br/>GET /places/search?types=city] --> S[Search catalog first<br/>cities.search_name]
    S -->|found| R1[Return destinationSlug]
    S -->|not enough results| X[Provider search<br/>Open-Meteo Geocoding<br/>fallback: GeoNames searchJSON]
    X --> L[Return suggestions with ref geonames:ID<br/>NOT stored yet]
    L --> U{User opens it or<br/>adds it to a trip?}
    U -- no --> N[Nothing stored]
    U -- yes --> M{geonames_id<br/>already in cities?}
    M -- yes --> E[Use existing row]
    M -- no --> I[Insert city:<br/>slug generated, source data from provider,<br/>is_featured = false]
    I --> E
```

Rules:

- **Search never writes.** Only an explicit user action (open the destination page or add it to a
  trip) creates a row. Typing in a search box cannot fill the database.
- **Only GeoNames-identified results may become cities.** This gives every city the same identity
  key. Geoapify is used for places, not for creating cities. (⚠️ Using Open-Meteo Geocoding here
  depends on U9: its `id` must be confirmed to be the GeoNames ID; otherwise GeoNames
  `searchJSON` is used.)
- Insert uses `INSERT … ON CONFLICT (geonames_id) DO NOTHING` followed by a read. Two users
  materializing the same city at the same time end up with one row.
- Materialization endpoint (proposed): `POST /api/v1/destinations/import` with
  `{ "ref": "geonames:<id>" }`. It is authenticated and rate limited, and returns the
  `Destination`. 💬 Alternatively the trip planner calls it internally when a stop's city is new.

### 4.4 Preserving the frontend `Destination` DTO

All three tiers are rows in `cities`, so `GET /destinations` and `GET /destinations/:slug`
return the same unchanged `Destination` shape. Imported cities have an empty `description`.
The API returns a computed sentence instead ("Gaziantep is a city in Türkiye."), so the
frontend's required `description: string` is always filled. 💬 This is presentation logic and
not stored.

---

## 5. Avoiding duplicate records

### 5.1 Identity keys per entity

| Entity | Canonical identity | Secondary matching | DB enforcement |
|---|---|---|---|
| Country | ISO 3166-1 alpha-2 (`code`) | ISO3 | PK + UNIQUE `iso3` (existing) |
| City | **`geonames_id`** | `wikidata_id`; then country + normalized name + distance < 20 km | UNIQUE `geonames_id` (existing), UNIQUE `wikidata_id` (proposed) |
| Place | **OSM object** `(source = OPENSTREETMAP, external_id = 'node/123')` | Name + distance < 50 m inside the same city | UNIQUE `(source, external_id)` (existing) |
| City image | `(city_id, provider, external_id)` | — | Proposed UNIQUE (deferred) |
| Local food | `(country_code, name)` | — | UNIQUE (existing) |

### 5.2 Rules

1. **Match by ID before name.** A city from any provider is resolved by `geonames_id`, then by
   `wikidata_id`. Name matching is only a last-resort *suggestion* for curation scripts and is
   never applied automatically in requests.
2. **Same name ≠ same city.** Paris (FR) and Paris (Texas, US) have different GeoNames IDs and
   different slugs (database-architecture §5.2).
3. **Provider-independent place identity.** Geoapify, Overpass and OpenTripMap all expose
   OpenStreetMap objects. TRIPLY stores the **OSM reference** (`node/…`, `way/…`, `relation/…`)
   as `external_id` with `source = OPENSTREETMAP`, regardless of which API delivered it. Switching
   provider therefore does not create duplicates. (⚠️ U11: verify the field names Geoapify uses for
   the raw OSM ID.)
4. **Curated place = OSM place.** A curated guide place that exists in OSM should keep its OSM
   reference too. Otherwise the curated row and a later saved search result become duplicates.
   This requires a small change (§7.2, `is_curated`).
5. **Coordinates are not identity.** They are only used for the proximity checks above, because
   providers place the same city centre differently, sometimes kilometres apart.
6. **Time zones come with the city** (GeoNames `timezone`) and are never fetched per request.

---

## 6. Slugs and international names

### 6.1 Normalization (shared with search)

The same function as database-architecture §5.20 is used, extended for slug generation:

| Step | Example |
|---|---|
| Explicit Turkish mapping before lower-casing: `İ→i`, `I→i`, `ı→i` | `İzmir → izmir`, `ISPARTA → isparta` |
| NFKD + remove combining marks | `Zürich → zurich`, `São Paulo → sao paulo`, `Kraków → krakow` |
| Explicit letters that NFKD does not decompose: `ß→ss`, `æ→ae`, `ø→o`, `ł→l`, `đ→d`, `œ→oe`, `þ→th` | `Łódź → lodz`, `Tromsø → tromso` |
| Lower-case, trim, collapse whitespace | |
| **Slug only:** non `[a-z0-9]` → `-`, collapse and trim `-` | `Washington, D.C. → washington-d-c` |

Non-Latin names (e.g. 東京, Москва) do not produce slugs by transliteration. The GeoNames
English `name`/`asciiname` (`Tokyo`, `Moscow`) is used for the slug and the display name, and the
native spelling goes to `local_name`. Both are included in `search_name`, so searching for
"Москва" or "Moscow" both work.

### 6.2 Slug assignment algorithm

1. **Reserved first:** the 12 existing frontend slugs are seeded unchanged before any import.
2. Cities are processed in **descending population**, so the best-known city gets the short slug
   (`paris` = Paris, France).
3. Candidate sequence, first free one wins:
   `name` → `name-<cc>` → `name-<admin-region>-<cc>` → `name-<geonamesId>`.
   (Examples: `paris`, `paris-us`, `paris-texas-us`, `springfield-4409896`.)
   💬 The short country form comes first; the admin-region form only separates same-named cities
   in one country, and is skipped when the region has the city's name (`sinop-tr`, not
   `sinop-sinop-tr`). Turkish provincial centres are processed before other cities.
4. Empty or invalid result (e.g. only symbols) → `city-<geonamesId>`.
5. **Immutability:** an existing slug is never recomputed, even if the name or population changes
   on re-import. Tier-3 cities get their slug at materialization time with the same algorithm.
6. Uniqueness is guaranteed by the existing `UNIQUE (slug)`. The generator retries the next
   candidate on a unique-violation.

### 6.3 Display names

`name` = English display name (as in the frontend mock, `Izmir`). `local_name` = native
spelling (`İzmir`). GeoNames `alternatenames` are not stored (large and noisy).
💬 A future `search_aliases` column could hold a few historical names (`Smyrna`), but this is
not needed now.

---

## 7. Database impact

The 18-table baseline remains valid. **No new tables are required** for external API
integration: weather, rates, routes, matrices and search results are cached in memory or
computed.

### 7.1 Before the first migration (Phase 1: `countries`, `cities`)

| # | Change | Type | Why now |
|---|---|---|---|
| E1 | **Seed source for `countries`:** mledoze/countries + GeoNames instead of REST Countries | Process, no schema change | REST Countries forbids storing data longer than 3 days. This must be decided before the seed script is written. |
| E2 | **Fix the slug and normalization algorithm (§6)** and the population threshold (§4.1) | Process, no schema change | Slugs are immutable once published. Changing the algorithm after seeding would break URLs. |
| E3 | **Add `cities.wikidata_id text NULL UNIQUE`**, CHECK `~ '^Q[0-9]+$'` | Column | Gives an unambiguous key for Wikipedia, Wikivoyage and Commons lookups (a title search for "Paris" is ambiguous). Adding it in the first migration avoids a backfill migration. *Strictly speaking it could be added later*, but it is cheap now. |
| E4 | **Rule: every imported or materialized city has a `geonames_id`.** It is enforced in the import code. The column stays **nullable** so the team can still add a curated non-GeoNames destination in an exceptional case. | Application rule | Dedupe key (§5). 💬 A NOT NULL constraint is the stricter alternative (see D17). |

No other Phase 1 change is needed. `cities.timezone`, `population`, `admin_region`,
`local_name`, `geonames_id` and `search_name` in the existing design already cover the
GeoNames data.

### 7.2 Deferred (until the phase that uses them)

| # | Change | Phase | Reason it can wait |
|---|---|---|---|
| L1 | Extend `data_source` enum with `WIKIMEDIA`, `UNSPLASH` | 2 (images) | `ALTER TYPE … ADD VALUE` is a cheap, non-breaking migration. |
| L2 | `city_images`: add `source data_source`, `external_id text`, `author_url text`, UNIQUE `(city_id, source, external_id)` | 2 | Needed for Unsplash attribution (photographer link) and to avoid duplicate images on re-curation. The existing `attribution`/`license`/`source_url` columns remain. |
| L3 | `places`: add `is_curated boolean NOT NULL DEFAULT false`. `source` then describes **where the identity comes from** (`OPENSTREETMAP` for an OSM-backed curated place) and `is_curated` describes **who wrote the content**. The CHECK `source = 'TRIPLY' OR external_id IS NOT NULL` remains valid. | 2 | Prevents curated and saved copies of the same OSM place (§5.2 rule 4). Only relevant when places are created. |
| L4 | `places`: optional `wikidata_id` | 2 (optional) | Only if landmark summaries are shown. |
| L5 | `local_foods`: add `source_url text`, `license text` | 7 (enhancement) | Attribution of reference material and images. |
| L6 | `place_category` mapping table **in code** (Geoapify category → TRIPLY enum) and possibly new enum values (`VIEWPOINT`, `BEACH`, `HISTORIC`) | 2 | Enum values can be added later. Indoor/outdoor for weather-aware suggestions is **derived from the category** in code, so no column is needed. |

### 7.3 Considered and rejected

| Idea | Reason |
|---|---|
| `weather_cache`, `exchange_rates` tables | Short-lived data. An in-memory cache is sufficient and quotas are high. Revisit only if a sleeping free host causes quota problems. |
| `external_cache` generic JSON table | It would store provider JSON whose storage terms are sometimes unclear (Open-Meteo), and it adds JSONB, which the design avoids. |
| `routes` / `route_legs` tables | Routes are recomputed cheaply; the order is already persisted in `position`. |
| `city_aliases` table | Not needed until historical-name search is a requirement (§6.3). |
| Separate `geonames_cities` staging table | The import script streams the dump file and upserts directly. A staging table would duplicate 25,000 rows. |

---

## 8. Recommended implementation order

This order is integrated into the existing roadmap phases (backend-roadmap §3) and is adjusted
for external data. Each step keeps the frontend unblocked.

| Step | Roadmap phase | Work | External dependency |
|---|---|---|---|
| 1 | 1 | Normalization + slug utility with shared test cases (Person 1) | None |
| 2 | 1 | Migration `countries`, `cities` (+ E3) | None |
| 3 | 1 | Seed countries (mledoze + GeoNames) and the 12 featured cities (identical slugs, GeoNames IDs looked up) | Static downloads at seed time |
| 4 | 1 | `GET /countries`, `/destinations`, `/destinations/:slug` | None (DB only) |
| 5 | 1 | `import-cities.ts` for tier 2 (threshold agreed) | GeoNames dump |
| 6 | 2 | `integrations/http` foundation: client, cache, deduplication, errors, User-Agent, fixtures | — |
| 7 | 2 | `GET /destinations/:slug/weather` (Open-Meteo, **no key**) — quickest visible win | Open-Meteo |
| 8 | 2 | `GET /destinations/:slug/guide` with overview (curated → Wikipedia) and foods | Wikipedia |
| 9 | 2 | Curation script for featured cities: Unsplash images (+ L1, L2) | Unsplash (key, demo tier) |
| 10 | 2 | Places: curated seed + Geoapify nearby (+ L3) | Geoapify (key) |
| 11 | 3 | Identity (unchanged from roadmap) | None |
| 12 | 4 | Trip planning + `GET /places/search` + tier-3 materialization + `POST /routes/calculate` | Geoapify, OSRM fallback |
| 13 | 5–6 | Collaboration, sharing, PDF, photos (unchanged) | Supabase Storage |
| 14 | 7 | `POST /routes/optimize` (own solver), passport & scratch map, weather-aware suggestions | Matrix provider |
| 15 | 7 | `GET /currencies/rates` + expense conversion | Frankfurter |

---

## 9. Risks and practical alternatives

| Risk | Likelihood | Impact | Mitigation / alternative |
|---|---|---|---|
| A free tier or policy changes (REST Countries already did) | Medium | Medium | Provider ports + fallbacks; seeds from static files; re-verify terms before the demo |
| Provider outage during the presentation | Medium | High | Graceful degradation (§4 of architecture); warm caches before the demo; featured cities rely mostly on DB data |
| Geoapify daily credits exhausted (3,000) | Low–Medium | Medium | Caching, quota guard at 90 %, OSRM/Open-Meteo fallbacks; places of featured cities stored in DB |
| Unsplash demo limit (50 req/h) | Low | Low | Unsplash only in the curation script; production approval optional |
| Wikipedia REST API (RESTBase) deprecation | Medium | Low | Isolated client; Action API alternative; curated descriptions for featured cities |
| Wikimedia 2026 rate limits change | Medium | Low | Compliant User-Agent, ≤ 3 concurrent, 7-day cache |
| Nominatim/OSRM/Overpass policy violation (blocking) | Low if rules kept | Medium | Never used per keystroke; 1 req/s limiter; identifying User-Agent |
| License violation through missing attribution | Medium | High (academic + legal) | `attribution[]` in every response; a frontend credits component; "Data sources" page |
| Share-alike (CC BY-SA) obligations | Low | Medium | Wikipedia text shown as quoted, attributed, unmodified; curated text written independently |
| Duplicate cities/places | Medium | Medium | ID-based identity (§5), unique constraints, `ON CONFLICT` |
| Slug regret after publishing | Low | High | Algorithm fixed before first seed (E2); immutability |
| Open-Meteo non-commercial clause | Low | Medium | Project stays non-commercial (no ads, no subscriptions). A commercial launch needs a paid plan. |
| Free host sleep clears in-memory cache | High | Low | Acceptable: only extra provider calls; quotas comfortable |
| One person registers provider accounts | — | — | Keys belong to the project, are stored only in `.env` and the hosting dashboard, and are never committed |

---

## 10. Decisions requiring approval

Accepted in Stage 6 and **not repeated**: ISO codes, country visits as stamps, `owner_id`, notes
on stops, link invitations, hashed tokens, private photo storage, JWT + refresh tokens, guest
drafts in the browser, error codes. Currency conversion stays a planned enhancement, and no
second Supabase project is created.

| # | Decision | Recommendation |
|---|---|---|
| D15 | Country seed source | mledoze/countries (ODbL) + GeoNames (CC BY), **not** REST Countries |
| D16 | Worldwide catalog | Three tiers: featured + major cities (capitals or ≥ 100,000 inhabitants, tunable) + on-demand materialization |
| D17 | City identity | `geonames_id` required by code (nullable column) **or** NOT NULL in the schema |
| D18 | Add `cities.wikidata_id` in the first migration | Yes (cheap, avoids a backfill) |
| D19 | Primary place, search and routing provider | Geoapify (free account, no card). One team member registers a project account |
| D20 | Destination images | Unsplash via a curation script (app registration, demo tier) + Wikipedia/Commons fallback |
| D21 | Stop-order optimization | Own solver over a provider travel-time matrix (exact ≤ 8, heuristic above) |
| D22 | Creative features for the final | Digital passport & scratch map, smart route optimization, weather-aware suggestions (+ Surprise Me as a bonus) |
| D23 | Map tiles (frontend, Person 1) | MapLibre GL JS + OpenFreeMap |
| D24 | `include=nearby` place DTO extension (`ref`, `isSaved`) | Agree with Person 1 before Phase 2 |
