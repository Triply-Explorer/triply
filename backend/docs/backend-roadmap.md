# TRIPLY — Backend Implementation Roadmap

| | |
|---|---|
| **Status** | Proposal for team review |
| **Owner** | Person 2 (backend & database) |
| **Related documents** | [database-architecture.md](database-architecture.md) · [erd.md](erd.md) · [api-contract.md](api-contract.md) |

---

## 1. Current state

| Area | Status |
|---|---|
| Express 5 + TypeScript (strict, ESM) foundation | ✅ Done |
| Security middleware (Helmet, CORS, body limit), central error handling | ✅ Done |
| Zod-validated environment configuration | ✅ Done |
| Prisma 7 + `@prisma/adapter-pg` connection to Supabase, verified TLS | ✅ Done |
| `GET /api/v1/health` and `GET /api/v1/health/db` | ✅ Done |
| Automated tests (Vitest + Supertest) | ✅ 47 passing |
| Database architecture, ERD and API contract | ✅ Documented (this stage) |
| Database tables | 🟡 `countries`, `cities`: Prisma models + migration (Stage 7), **validated on a disposable local PostgreSQL 17 (Stage 8, 94 DB tests), not applied to Supabase** |
| Search normalization and slug utilities | ✅ Implemented and tested (Stage 7) |

---

## 2. Guiding principles

1. **Unblock the frontend first.** Person 1 already has an Explore page on mock data;
   the catalog endpoints replace that mock and have no dependency on authentication.
2. **One domain per phase, one migration per phase.** Small, reviewable steps that can be
   demonstrated individually.
3. **Course requirements before enhancements.** Every phase up to 6 maps to a required
   feature; Phase 7 contains TRIPLY extras.
4. **Contract first.** Endpoint details are added to `api-contract.md` *before*
   implementation, so Person 1 can build against them in parallel.

---

## 3. Phases

### Phase 0 — Design approval *(this stage)*

- Review the four documents together.
- Decide the open questions in §6.
- **Exit criterion:** decisions D1–D14 answered; contract for Phase 1 accepted by Person 1.

### Phase 1 — Destination catalog core ⭐ highest priority

Goal: Person 1 can replace the 12-city mock dataset.

| Step | Work | Course requirement |
|---|---|---|
| 1.1 | Shared API building blocks: `code` in error responses, Zod request validation middleware, pagination/sort helpers, response helpers | REST JSON API |
| 1.2 | Search normalization utility + shared test cases agreed with Person 1 — ✅ implemented (Stage 7); sharing with Person 1 pending | — |
| 1.3 | Prisma models + migration: `countries`, `cities` (incl. custom CHECK SQL) — 🟡 prepared (Stage 7), validated locally + made atomic with `BEGIN`/`COMMIT` (Stage 8); awaiting team review and `migrate deploy` on Supabase | Relational DB |
| 1.4 | Idempotent seed: all countries + the 12 frontend cities with **identical slugs** | — |
| 1.5 | `GET /countries`, `GET /destinations`, `GET /destinations/:slug` | Place search (catalog side) |
| 1.6 | Tests: unit tests with mocked Prisma, plus integration tests against a test database (D14) | — |

**Deliverable for Person 1:** live catalog endpoints matching the existing `Destination` interface.

### Phase 2 — Destination guides

| Step | Work |
|---|---|
| 2.1 | Migration: `places`, `city_images`, `local_foods` |
| 2.2 | Seed curated places, images (with attribution) and foods for the 12 cities |
| 2.3 | `GET /destinations/:slug/places`, extend detail with `images` and `localFoods` |
| 2.4 | `GET /destinations/:slug/weather` (Open-Meteo, in-memory cache, no table) |
| 2.5 | `GET /countries/:code` country guide |

### Phase 3 — Identity and access

| Step | Work | Course requirement |
|---|---|---|
| 3.1 | Migration: `users`, `refresh_tokens` | Authentication |
| 3.2 | Register, login, refresh (rotation + reuse detection), logout, `GET/PATCH/DELETE /users/me` | Authentication |
| 3.3 | Auth middleware (`requireAuth`), rate limiting on auth routes | Authorization |
| 3.4 | Security tests: hashing, token expiry, reuse detection, no sensitive fields in responses | — |

### Phase 4 — Trip planning core

| Step | Work | Course requirement |
|---|---|---|
| 4.1 | Migration: `trips`, `trip_cities`, `trip_days`, `trip_stops` (composite FKs, CHECKs) | Multi-day, multi-location trips |
| 4.2 | Trip CRUD; full itinerary `GET /trips/:tripId` | CRUD, day-by-day itinerary |
| 4.3 | City route, days and stops CRUD; stop notes | Notes on stops |
| 4.4 | Transactional reorder endpoints for cities and stops | Itinerary planning |
| 4.5 | Trip authorization service (owner/editor/viewer), 404 for non-members | Authorization |
| 4.6 | `GET /places/search` proxy to the map provider (D7); saving a searched place into `places` when added as a stop | Map API integration, place search |

### Phase 5 — Collaboration and sharing

| Step | Work | Course requirement |
|---|---|---|
| 5.1 | Migration: `trip_members`, `trip_invitations` (partial unique index), `trip_share_links` | Collaboration |
| 5.2 | Members management, invitations (create, preview, accept, decline, revoke) | Invitations |
| 5.3 | Share links (create, list, revoke), public `GET /shared/:token` | Public sharing via link |
| 5.4 | PDF export for members and share links | Sharing via PDF |

### Phase 6 — Photos

| Step | Work | Course requirement |
|---|---|---|
| 6.1 | Private Supabase Storage bucket, server-side upload with type/size validation | Photos on stops |
| 6.2 | Migration: `stop_photos`; signed URLs in itinerary responses | Photos on stops |
| 6.3 | Deletion and orphan clean-up | — |

**After Phase 6 every course requirement is covered.**

> **Status (2026-12-18):** phases 1–6 are implemented (simplified where api-contract §7.6–§7.12
> says so), plus country guide (§5.5), favorites, passport and route optimization from phase 7.
> Expenses and phase 8 are not implemented.

### Phase 7 — TRIPLY enhancements

Independent of each other; order by team interest and remaining time.

| Feature | Tables | Depends on |
|---|---|---|
| Favorites | `favorites` | Phases 2, 3 |
| Expenses (multi-currency, private) | `expenses` | Phase 4 |
| Digital passport, stamps, scratch-map statistics | `country_visits` | Phases 1, 3 |
| Route optimization suggestion | — | Phase 4 |

### Phase 8 — Optional future features

Surprise Me, Travel Wrapped, digital postcards, weather-based packing lists, KML export.
No schema work is planned. Re-evaluate only after Phase 7.

---

## 4. Dependencies

```mermaid
flowchart LR
    P0["Phase 0<br/>Design approval"] --> P1["Phase 1<br/>Catalog core"]
    P1 --> P2["Phase 2<br/>Guides"]
    P0 --> P3["Phase 3<br/>Identity"]
    P1 --> P4["Phase 4<br/>Trip planning"]
    P3 --> P4
    P4 --> P5["Phase 5<br/>Collaboration & sharing"]
    P4 --> P6["Phase 6<br/>Photos"]
    P2 --> P7["Phase 7<br/>Enhancements"]
    P4 --> P7
    P1 -.->|unblocks| FE["Frontend:<br/>replace mock data"]
```

### 4.1 Work that can proceed in parallel

| Who | Can work on | While backend is in |
|---|---|---|
| Person 1 | Integrate catalog endpoints, country filter, detail panel | Phase 2 onwards |
| Person 1 | Login/register screens against the contract (mocked responses) | Phase 1–2 |
| Person 1 | Trip planner UI with local mock data shaped like the planned DTOs | Phase 1–3 |
| Person 1 | 3D globe, local time display (from `timezone`), scratch map rendering | Any time |
| Person 2 | Phase 2 and Phase 3 are independent and can be swapped | — |
| Either | Writing seed content: city descriptions, curated places, local foods | Any time |

### 4.2 Definition of done (every phase)

- Migration SQL reviewed (including custom SQL) and applied with `prisma migrate deploy`.
- Endpoints documented in `api-contract.md` with examples.
- Automated tests for success, validation errors, authorization and not-found cases.
- `npm run typecheck`, `npm run build`, `npm test`, `npm audit` all pass.
- Person 1 informed of new or changed endpoints.

---

## 5. Risks

| Risk | Impact | Mitigation |
|---|---|---|
| **Supabase Free projects pause after about a week of inactivity** | API down on demo day | Use the project regularly; check the dashboard before presentations; keep a `pg_dump` backup |
| Supabase Free limits (500 MB database, 1 GB storage) | Uploads or seeds fail | Compress photos (WebP, max 10 MB), seed a curated city subset, no large raw imports |
| Search results differ between frontend and backend | Inconsistent UX | One shared normalization spec and test list (Phase 1.2) |
| Custom SQL (CHECKs, partial indexes) drifting from Prisma | Lost constraints after a later migration | Review every migration for `DROP CONSTRAINT`; `prisma migrate diff` check (Stage 8: Prisma 7.10.1 ignores existing CHECKs, diff empty); re-run the opt-in local DB suite (`npm run test:db`, database-architecture §12.2) |
| External API terms (caching restrictions, rate limits) | Legal or availability problems | OpenStreetMap-based provider (D7); server-side proxy with caching and rate limiting; attribution displayed |
| Concurrent edits by collaborators (reordering) | Lost updates | Transactional reorder with full ID list; `409 CONFLICT` and reload |
| Both team members sharing one database for development | Test data collisions, accidental data loss | Separate test database (D14); never `prisma db push` |
| Scope (18 tables, 2 people) | Unfinished required features | Phases 1–6 first; Phase 7 only after all requirements work |
| Account deletion leaving files in storage | Privacy issue, wasted storage | Delete storage objects in the service layer + periodic orphan clean-up |

---

## 6. Decisions requiring team approval

| # | Decision | Recommendation | Alternative |
|---|---|---|---|
| D1 | Country primary key | ISO alpha-2 code (`TR`) | UUID + unique code |
| D2 | `passport_stamps` table | Merge into `country_visits` (one stamp per country) | Separate stamp per trip/visit |
| D3 | Trip ownership | `trips.owner_id`; `trip_members` only for editors/viewers | Owner as a member row with role `OWNER` |
| D4 | Stop notes | One `notes` column per stop (last edit wins) | `stop_notes` table with author and history |
| D5 | Invitation delivery | E-mail-bound invitation; link copied by the owner (no e-mail service in MVP) | Send e-mails through a provider (e.g. Resend) |
| D6 | Share/invite tokens | Store only hashes; full link shown once | Store plain tokens so links can be re-displayed |
| D7 | Map / place search provider | OpenStreetMap-based (e.g. Nominatim/Photon/Geoapify) — storable data | Google Places / Mapbox (stricter caching terms) |
| D8 | Photo storage | Private Supabase Storage bucket + signed URLs | Public bucket |
| D9 | Authentication | Own implementation (JWT + rotating refresh tokens) — demonstrates the requirement | Supabase Auth |
| D10 | Money | `numeric(15,3)`, totals per currency, no conversion in MVP | Store exchange rate and convert to trip currency |
| D11 | Continents | Per-city continent + primary country continent; labels `Europe`, `North America`, … | Country-to-continent many-to-many table |
| D12 | Guest mode | Browser-only drafts, imported after sign-up | Anonymous server-side sessions |
| D13 | Error format | Add machine-readable `code` (+ `details` for validation) | Keep `message` only |
| D14 | Shadow / test database | Second free Supabase project (no local install needed) | Local PostgreSQL |
