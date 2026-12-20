# Trip items: saved places, visits and day plans (Phase 2 design)

Status: **design only**. No migration has been created or applied.
Scope: saving Discover suggestions to a trip, marking them visited, placing them on a day and
in a time slot, and ordering them. City order/dates (Phase 3), collaborators and flights
(Phase 4) are out of scope.

## 1. What the journey page needs

| Action in the UI | Stored as |
|---|---|
| "Save" a museum, historic place, restaurant or café (Geoapify) | a `trip_items` row, `source = GEOAPIFY` |
| "Save" a local dish | a `trip_items` row, `source = LOCAL_FOOD` |
| "Add to day 3, morning" | `day`, `slot` on the row |
| Drag to reorder inside a day | `position` within `(trip, day, slot)` |
| "Visited" | `visited_at` |
| A personal note | `note` |

## 2. Table `trip_items`

| Column | Type | Rules |
|---|---|---|
| `id` | `uuid` PK | `gen_random_uuid()` |
| `trip_id` | `uuid` NOT NULL | part of the composite FK below |
| `city_id` | `uuid` NOT NULL | the stop this item belongs to; FK `(trip_id, city_id)` → `trip_destinations(trip_id, city_id)` **ON DELETE CASCADE** (removing a city from a trip removes its items; see §6) |
| `source` | enum `TripItemSource`: `GEOAPIFY`, `LOCAL_FOOD` | |
| `external_id` | `text` NULL | Geoapify `place_id`; required when `source = GEOAPIFY`, max 512 |
| `local_food_id` | `uuid` NULL | FK → `local_foods(id)` **ON DELETE SET NULL**; required when `source = LOCAL_FOOD` at insert |
| `category` | `text` NOT NULL | `museum`, `historic`, `restaurant`, `cafe`, `attraction`, `food` (CHECK) |
| `name` | `text` NOT NULL | snapshot, 1–200, not blank, no control characters |
| `address` | `text` NULL | snapshot, ≤ 300 |
| `latitude` / `longitude` | `double precision` NULL | snapshot; both or neither; −90..90 / −180..180 |
| `note` | `text` NULL | ≤ 500 |
| `visited_at` | `timestamptz` NULL | set by "Visited", cleared by "Not visited" |
| `day` | `date` NULL | NULL = saved but not scheduled; must lie within the trip's dates (service check, §5) |
| `slot` | enum `TripItemSlot`: `MORNING`, `AFTERNOON`, `EVENING` NULL | CHECK `slot IS NULL OR day IS NOT NULL` |
| `position` | `integer` NOT NULL DEFAULT 0 | order within `(trip_id, day, slot)`; rewritten by the reorder endpoint |
| `created_at`, `updated_at` | `timestamptz` | `updated_at` refreshed on change; the trip's `updated_at` too (same transaction, as for destinations) |

Constraints and indexes:

- `UNIQUE (trip_id, external_id) WHERE source = 'GEOAPIFY'` — a place is saved once per trip (409).
- `UNIQUE (trip_id, local_food_id) WHERE local_food_id IS NOT NULL` — a dish once per trip.
- `CHECK` that `external_id` is set for `GEOAPIFY` rows.
- Index `(trip_id, day, slot, position, id)` for the day plan; `(trip_id, created_at, id)` for the saved list.
- RLS enabled and `REVOKE ALL` from the Supabase API roles, exactly like `local_foods` and
  `country_visits` in `20261216120000_local_foods_passport` (the API is the only door).
- Additive only: no existing table or column changes. `trip_destinations` already has
  `UNIQUE (trip_id, city_id)`, which the composite FK needs.

Why a snapshot (name, address, coordinates) instead of only `place_id`: the day plan must render
without calling Geoapify for every item, and must survive the place disappearing from OSM.
Geoapify allows storing results (§7).

## 3. Endpoints (all under `/api/v1/trips/:tripId`, `requireAuth`, owner only → 404 otherwise)

| Method & path | Body / query | Result |
|---|---|---|
| `GET /items` | `?day=YYYY-MM-DD` \| `?day=none`, `?visited=true\|false` | `200` `TripItem[]`, ordered by day (nulls last), slot, position |
| `POST /items` | `{ cityId, source, externalId?, localFoodId?, category, name, address?, latitude?, longitude?, note?, day?, slot? }` | `201` `TripItem`; `409 TRIP_ITEM_EXISTS`; `400` day outside trip / slot without day; `404 DESTINATION_NOT_IN_TRIP` |
| `PATCH /items/:itemId` | any of `{ note, day, slot, visited: boolean }` (`day: null` unschedules) | `200` `TripItem` |
| `PUT /items/order` | `{ day: date \| null, slot: Slot \| null, itemIds: uuid[] }` | `200` the reordered list; every id must belong to the trip, day and slot (`400` otherwise); positions written 0..n−1 in one transaction |
| `DELETE /items/:itemId` | | `204` |

`TripItem` (response):

```json
{
  "id": "uuid", "tripId": "uuid", "cityId": "istanbul",
  "source": "geoapify", "externalId": "51a1…", "localFoodId": null,
  "category": "museum", "name": "Çinili Hamam Museum & Cistern",
  "address": "…, Fatih, İstanbul", "latitude": 41.01, "longitude": 28.96,
  "note": null, "visitedAt": null, "day": "2027-03-12", "slot": "morning", "position": 0,
  "attribution": { "text": "© OpenStreetMap contributors", "url": "https://www.openstreetmap.org/copyright" },
  "createdAt": "…", "updatedAt": "…"
}
```

`cityId` is the destination slug, as everywhere else in the API. Limits: at most 300 items per
trip (`400 TRIP_ITEMS_LIMIT`), rate limit as the other trip writes.

## 4. Trusting the snapshot

The client sends the snapshot it was shown. Two options:

1. **Validate only** (recommended for Phase 2): zod shape and bounds, the point must lie
   within 25 km of the city, `category` must match the request. Cheap, no extra API credits.
2. **Verify with Geoapify Place Details** by `place_id` before insert. Stronger, but one
   extra billed call per save; the endpoint and its credit cost must be confirmed first.

`LOCAL_FOOD` rows are always copied server-side from `local_foods` (the client sends only the id).

## 5. Rules kept in the service (not expressible as CHECKs)

- `day` ∈ `[trip.start_date, trip.end_date]`. When a trip's dates change (`PUT /trips/:id`),
  items whose day falls outside the new range are **unscheduled** (`day`, `slot` → NULL) in the
  same transaction; nothing is deleted.
- `cityId` must be one of the trip's destinations (the composite FK also enforces it).
- New items go to the end of their `(day, slot)` group (`max(position) + 1`).

## 6. Decisions to confirm

1. Removing a city from a trip deletes its saved items (cascade). Alternative: block the removal
   while items exist (`409`).
2. "Visited" does not stamp the passport automatically; the Guide chapter can suggest it
   (`PUT /me/passport/:code` with `tripId`, `source = TRIP`, already in the schema).
3. Snapshot trust: option 1 or 2 in §4.

## 7. Geoapify licence and terms (checked 2026-12-18)

Sources read: <https://apidocs.geoapify.com/docs/places/>, <https://www.geoapify.com/places-api/>,
<https://www.geoapify.com/terms-and-conditions/> (version 5, 2 Feb 2024),
<https://www.geoapify.com/pricing/>. (<https://www.geoapify.com/faq/> returned 404.)

- **Storing is allowed.** Places API docs: "Cache/store results with no limits." Places API
  FAQ: "you are allowed to cache, store, and redistribute the results obtained from the API
  without any additional limits or restrictions", provided "you must adhere to the required
  attribution guidelines". No plan-specific restriction on storage was found.
- **Attribution is required.** Terms: "When using the Services, you must always provide
  OpenStreetMap attribution" and "Geoapify attribution is mandatory when using Free subscription
  plan." The Places FAQ repeats both. → Wherever saved items are shown, show
  "© OpenStreetMap contributors" (link to /copyright) and, on the free plan,
  "Powered by Geoapify". The Discover chapter already shows the attribution the API returns.
- **ODbL.** Responses carry `license: "Open Database Licence"`. Geoapify's pages say nothing
  about share-alike. Our reading (not legal advice): saved items are OSM-derived data; showing
  them to their owner is a "Produced Work" (attribution suffices), but if TRIPLY ever
  publishes or exports the collected items as a database, ODbL share-alike may apply to that
  derived database. **Get a legal review before any public export or sharing of item data.**
  Mitigations already in this design: store only name, address, coordinates, category and
  `place_id`; keep the attribution per row; never expose a bulk endpoint across users.

## 8. Implementation plan (when approved)

1. Prisma models + additive migration (with RLS/REVOKE), `prisma validate`, migration test.
2. `tripItem.service.ts`, validators, controller, routes; unit tests with the existing mocks and
   DB integration tests (`test:db`) for the FKs, partial uniques and the date-change rule.
3. API contract §7.3 extended; frontend `tripItems` API + context; Save / Visited / day plan
   and drag-and-drop in the journey page.
