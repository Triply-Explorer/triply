# TRIPLY — External API Integration Architecture

| | |
|---|---|
| **Status** | Proposal for team review (Stage 6) — no implementation |
| **Date** | 2026-12-12 |
| **Owner** | Person 2 (backend & database) |
| **Related documents** | [external-api-research.md](external-api-research.md) · [data-sourcing-strategy.md](data-sourcing-strategy.md) · [api-contract.md](api-contract.md) · [backend-roadmap.md](backend-roadmap.md) |

> This document **extends** the existing API contract. The existing four architecture
> documents were intentionally not modified in this stage; §7 lists what must be merged into
> them once this proposal is approved.

---

## Contents

1. [Goals and constraints](#1-goals-and-constraints)
2. [Layered structure](#2-layered-structure)
3. [Cross-cutting concerns](#3-cross-cutting-concerns)
4. [Graceful degradation](#4-graceful-degradation)
5. [Endpoint design](#5-endpoint-design)
6. [Creative features](#6-creative-features)
7. [Follow-up changes to existing documents](#7-follow-up-changes-to-existing-documents)

---

## 1. Goals and constraints

| Goal | How it is met |
|---|---|
| Replace any provider without touching frontend components | Frontend only sees **TRIPLY DTOs**; provider DTOs never leave the provider module. |
| A failed provider never breaks a destination page | Page data comes from PostgreSQL; external sections are loaded separately and fail independently (§4). |
| Few API calls per page view | Database first, server-side caching, request deduplication, one aggregated guide endpoint (§5.2). |
| API keys never reach the browser | All provider calls go through the backend; keys live in environment variables only. |
| Appropriate for two people | One Express process, in-memory caches, no queues, no Redis, no microservices, **no new runtime dependencies** (Node 24 `fetch` + existing Zod). |

---

## 2. Layered structure

### 2.1 Folder layout (proposed)

```text
backend/src/
├── integrations/                 # everything that talks to third parties
│   ├── http/
│   │   ├── httpClient.ts         # fetch wrapper: timeout, retry, User-Agent, logging, key redaction
│   │   ├── cache.ts              # TTL + LRU in-memory cache with in-flight deduplication
│   │   ├── rateLimiter.ts        # per-provider token bucket (e.g. 1 req/s for OSRM)
│   │   └── errors.ts             # ExternalServiceError (provider, kind, status)
│   ├── openMeteo/
│   │   ├── openMeteo.client.ts   # raw HTTP calls only
│   │   ├── openMeteo.schemas.ts  # Zod schemas of the provider's responses
│   │   └── openMeteo.mapper.ts   # provider DTO → TRIPLY domain object
│   ├── geoapify/                 # places, autocomplete, routing, matrix
│   ├── wikipedia/                # summaries, geosearch
│   ├── unsplash/                 # used by the curation script only
│   ├── frankfurter/
│   └── osrm/                     # fallback routing / matrix
├── services/                     # business logic, provider-agnostic
│   ├── weather.service.ts        # depends on a WeatherProvider interface
│   ├── guide.service.ts          # aggregates overview, images, foods, highlights
│   ├── placeSearch.service.ts
│   ├── routing.service.ts        # route calculation (provider) + optimization (own solver)
│   └── currency.service.ts
├── domain/
│   └── optimization/             # pure functions: tsp exact, nearest neighbour, 2-opt
├── controllers/ · routes/ · validators/   # unchanged pattern from the foundation
scripts/
├── seed-countries.ts             # static datasets → countries
├── import-cities.ts              # GeoNames dump → cities (idempotent upsert)
└── curate-city.ts                # one-off: images (Unsplash), description, places for featured cities
```

### 2.2 Dependency direction

```mermaid
flowchart LR
    FE[Frontend]
    subgraph API[Express backend]
        R[Routes + Zod<br/>request validation]
        C[Controllers]
        S[Services<br/>provider-agnostic]
        P[Provider ports<br/>TypeScript interfaces]
        A[Provider adapters<br/>client + schemas + mapper]
        H[httpClient<br/>timeout, retry, UA]
        K[(In-memory cache)]
        DB[(PostgreSQL<br/>Prisma)]
    end
    EXT[External APIs]

    FE -->|TRIPLY DTOs only| R
    R --> C --> S
    S --> DB
    S --> P
    A -.->|implements| P
    A --> H --> EXT
    S --> K
```

### 2.3 Provider ports

A service depends on an **interface**, never on a vendor. Example:

```ts
// services/ports.ts (illustrative)
export interface WeatherProvider {
  readonly name: 'open-meteo';
  getWeather(input: { latitude: number; longitude: number; days: number }): Promise<WeatherReport>;
}

export interface PlaceSearchProvider {
  readonly name: 'geoapify' | 'nominatim';
  autocomplete(input: { text: string; near?: LatLng; limit: number }): Promise<PlaceSuggestion[]>;
}

export interface TravelMatrixProvider {
  readonly name: 'geoapify' | 'osrm' | 'haversine';
  durations(points: LatLng[], mode: TravelMode): Promise<number[][]>; // seconds
}
```

Fallback chains are composed in one place (e.g. `matrixProviders = [geoapify, osrm, haversine]`),
so replacing a provider is a one-file change plus its adapter.

### 2.4 Request flow for a provider call

```mermaid
sequenceDiagram
    participant S as Service
    participant K as Cache
    participant H as httpClient
    participant X as Provider API
    S->>K: get(key)
    alt fresh hit
        K-->>S: cached value
    else in-flight request with same key
        K-->>S: shared promise (deduplicated)
    else miss
        K->>H: loader()
        H->>X: GET with timeout and User-Agent
        X-->>H: JSON
        H->>H: Zod parse, then map to TRIPLY object
        H-->>K: value
        K-->>S: value (stored with TTL)
    end
```

---

## 3. Cross-cutting concerns

| Concern | Decision |
|---|---|
| **HTTP client** | Node 24 global `fetch`. No axios or SDKs, so there are no new dependencies. |
| **Timeouts** | `AbortSignal.timeout()` per call: 3 s for interactive calls (weather, autocomplete, summary), 8 s for routing/matrix. Scripts may use longer timeouts. |
| **Retries** | At most **1 retry**, only for idempotent GETs, only on network errors, 502/503/504 or 429, with jittered backoff (300–800 ms). If `Retry-After` exceeds 2 s, the call fails fast and the fallback is used. No retries for POST to paid-credit endpoints. |
| **Rate limiting (outbound)** | Token bucket per provider: OSRM / Nominatim **1 req/s**, Wikimedia **≤ 3 concurrent**, Geoapify **≤ 5 req/s**. A request that would wait longer than its timeout fails over immediately. |
| **Rate limiting (inbound)** | Per-IP limits on proxy endpoints (`/places/search`, `/routes/*`) to protect provider quotas (e.g. 30 req/min/IP). Implemented as a small middleware. A library such as `express-rate-limit` is decided at implementation time. |
| **Daily quota guard** | A per-provider counter that resets at 00:00 UTC. When Geoapify reaches ~90 % of 3,000 credits, non-essential calls (place enrichment) stop and fallbacks are used. |
| **Caching** | In-memory **TTL + LRU** cache (bounded entry count). Keys are normalized (rounded coordinates, normalized search text). TTLs: data-sourcing §3. |
| **Deduplication** | The cache stores the **in-flight promise**, so 20 simultaneous requests for "Izmir weather" cause one provider call ("single-flight"). |
| **Response validation** | Every provider response goes through a **Zod schema** before mapping. A schema failure is an `ExternalServiceError(kind: 'BAD_RESPONSE')`, never a 500 crash. Schemas accept unknown extra fields (`.passthrough()` is not needed; parse only what is used). |
| **Data transformation** | Mappers are pure functions with unit tests and recorded sample fixtures. Units are fixed: metres, seconds, °C, ISO dates, decimal strings for money. |
| **API key protection** | Keys come from environment variables validated (optional) in `env.ts`, for example `GEOAPIFY_API_KEY` and `UNSPLASH_ACCESS_KEY`. Keys are never logged or sent to the frontend. A missing key **disables** the feature with a warning at startup instead of crashing. Geoapify uses a query-string key, so the logger redacts the `apiKey` parameter. |
| **User-Agent** | `TRIPLY/<version> (<project contact URL or email>)`. Required by Wikimedia, Nominatim, OSM tiles and the FOSSGIS servers. The contact value is configured in an environment variable and never hard-coded. |
| **Error handling** | `ExternalServiceError { provider, kind: 'TIMEOUT' \| 'RATE_LIMITED' \| 'UNAVAILABLE' \| 'BAD_RESPONSE' \| 'NOT_CONFIGURED' }`. Services translate it into a fallback or a degraded section. Only standalone proxy endpoints surface it as HTTP `502 UPSTREAM_ERROR`. |
| **Logging** | One structured line per provider call: provider, operation, status, duration, cache hit/miss, retry count. No URLs containing keys, no response bodies, no user data. Follows the existing sanitized logging style. |
| **Attribution** | Every external-data response includes an `attribution[]` array (provider, text, URL, license). The frontend renders it next to the data, as the licenses require. |
| **Testing** | Adapters are tested against stored fixtures; services are tested with fake providers. **No real provider calls in CI.** An optional manual `scripts/check-providers.ts` (like `check-db.ts`) can verify connectivity. |

---

## 4. Graceful degradation

**Rule:** a city page is composed of **independent sections**. Only the core destination
record (PostgreSQL) is required. Every external section may be missing.

| Section | Source | If the provider fails |
|---|---|---|
| Name, country, coordinates, short description | PostgreSQL | Page shows the standard error state (database down only) |
| Overview text | DB → Wikipedia (cached) | Computed sentence: "Izmir is a city in Türkiye." |
| Images | DB (`city_images`) → Wikipedia image | Neutral placeholder image |
| Weather | Open-Meteo | Widget hidden, "Weather unavailable" |
| Highlights / places | DB (`places`) → Geoapify | Curated places only, or an empty-state message |
| Local foods | DB (`local_foods`) | Section hidden |
| Route on map | Geoapify → OSRM | Straight lines between stops with "approximate" label |
| Currency conversion | Frankfurter → ExchangeRate-API | Original currency amounts only |

In aggregated responses, each section has a status:

```json
{ "status": "ok", "data": { … } }
{ "status": "unavailable", "data": null, "reason": "UPSTREAM_ERROR" }
```

The overall HTTP status stays **200** as long as the destination exists.

```mermaid
flowchart TD
    A[GET /destinations/:slug/guide] --> B{City in DB?}
    B -- no --> E[404 DESTINATION_NOT_FOUND]
    B -- yes --> C[Run sections in parallel<br/>Promise.allSettled]
    C --> O[overview]
    C --> I[images]
    C --> F[foods]
    C --> H[highlights]
    O & I & F & H --> M[Merge: fulfilled → ok<br/>rejected → unavailable]
    M --> R[200 with per-section status]
```

**Circuit breaker (light):** after 5 consecutive failures, a provider is skipped for 60 seconds,
so a provider outage does not add timeout latency to every request.

---

## 5. Endpoint design

Conventions follow [api-contract.md](api-contract.md): `/api/v1`, `{ success, data, meta? }`
envelope, camelCase JSON, machine-readable error `code`. **The existing `Destination` DTO is
unchanged.**

### 5.1 City page loading strategy

```mermaid
sequenceDiagram
    participant FE as Frontend
    participant API as TRIPLY API
    FE->>API: GET /destinations/izmir (DB only, fast)
    API-->>FE: DestinationDetail (renders header, map pin)
    par progressive loading
        FE->>API: GET /destinations/izmir/guide
        API-->>FE: overview, images, foods, highlights
    and
        FE->>API: GET /destinations/izmir/weather
        API-->>FE: current + 7-day forecast
    end
    Note over FE,API: Places list (paginated) only when the user opens the Places tab
```

A city page costs **3 requests** to TRIPLY. External calls happen only on cache misses.
`/images`, `/foods` and `/places` remain available as separate endpoints for tabs and
pagination.

### 5.2 Endpoint overview

| Method & path | Source | Auth | Cache (server) | New / existing |
|---|---|---|---|---|
| `GET /countries` | DB | Public | HTTP `max-age=3600` | Existing (§5.3 of contract) |
| `GET /destinations` | DB | Public | — | Existing; adds optional `featured` filter |
| `GET /destinations/:slug` | DB | Public | — | Existing |
| `GET /destinations/:slug/guide` | DB + Wikipedia | Public | 7 days per section | **New (aggregation)** |
| `GET /destinations/:slug/weather` | Open-Meteo | Public | 15 min current, 1 h forecast | **New** |
| `GET /destinations/:slug/places` | DB + Geoapify | Public | 7 days | Existing (extended) |
| `GET /destinations/:slug/images` | DB + Wikipedia | Public | 7 days | **New** |
| `GET /destinations/:slug/foods` | DB | Public | — | **New** (split from detail) |
| `GET /places/search` | Geoapify → Open-Meteo Geocoding | Public, rate limited | 24 h | **New** |
| `POST /routes/calculate` | Geoapify → OSRM | **Authenticated** | 1 h | **New** |
| `POST /routes/optimize` | Matrix provider + own solver | **Authenticated** | 1 h (matrix) | **New** |
| `GET /currencies/rates` | Frankfurter | Public | 6 h | **New** |

💬 Routing endpoints require authentication because they consume quota per call and
belong to trip planning. Guest drafts (browser-only) can show straight lines instead.

### 5.3 `GET /api/v1/countries` (existing; clarification)

`hasDestinations=true` remains the parameter for the Explore filter. It counts only cities
present in the `cities` table, so the dropdown lists exactly the countries with available
destinations, however the catalog grows. No change to the DTO.

### 5.4 `GET /api/v1/destinations` (existing; one optional addition)

New optional query parameter `featured=true` returns only curated cities (`is_featured`).
💬 The Explore page can start with featured cities and switch to the full list on search.
Default sort when no `q` is given: featured first, then population descending.

### 5.5 `GET /api/v1/destinations/:slug/guide`

> **Implemented (overview only)** — see api-contract.md §8.2 for the current response. Images,
> foods and highlights below are still planned. Error codes are standardized on
> `502 UPSTREAM_ERROR` (api-contract §3); the guide itself never fails on a provider error.

```http
GET /api/v1/destinations/izmir/guide?lang=en
```

```json
{
  "success": true,
  "data": {
    "slug": "izmir",
    "overview": {
      "status": "ok",
      "data": {
        "text": "İzmir is a metropolitan city on the western coast of Anatolia…",
        "source": "curated",
        "readMoreUrl": "https://en.wikipedia.org/wiki/İzmir",
        "travelGuideUrl": "https://en.wikivoyage.org/wiki/Izmir"
      }
    },
    "images": { "status": "ok", "data": [ { "url": "https://images.unsplash.com/photo-…", "altText": "Izmir clock tower at sunset", "credit": { "author": "Jane Doe", "authorUrl": "https://unsplash.com/@janedoe?utm_source=triply&utm_medium=referral", "provider": "Unsplash", "providerUrl": "https://unsplash.com/?utm_source=triply&utm_medium=referral", "license": null } } ] },
    "foods": { "status": "ok", "data": [ { "id": "…", "name": "Boyoz", "description": "…", "imageUrl": null, "imageAttribution": null } ] },
    "highlights": { "status": "unavailable", "data": null, "reason": "UPSTREAM_ERROR" }
  },
  "meta": {
    "attribution": [
      { "provider": "Wikipedia", "text": "Text from Wikipedia, CC BY-SA 4.0", "url": "https://en.wikipedia.org/wiki/İzmir", "license": "CC BY-SA 4.0" },
      { "provider": "OpenStreetMap", "text": "© OpenStreetMap contributors", "url": "https://www.openstreetmap.org/copyright", "license": "ODbL" }
    ]
  }
}
```

```ts
type SectionStatus<T> =
  | { status: 'ok'; data: T }
  | { status: 'unavailable'; data: null; reason: 'UPSTREAM_ERROR' | 'NOT_CONFIGURED' };

interface Attribution { provider: string; text: string; url: string; license: string | null; }

interface DestinationGuide {
  slug: string;
  overview: SectionStatus<{ text: string; source: 'curated' | 'wikipedia' | 'generated'; readMoreUrl: string | null; travelGuideUrl: string | null }>;
  images: SectionStatus<GuideImage[]>;
  foods: SectionStatus<LocalFood[]>;        // LocalFood as in api-contract §6.2
  highlights: SectionStatus<Place[]>;       // Place as in api-contract §6.4, max 6
}

interface GuideImage {
  url: string;
  altText: string;
  credit: { author: string | null; authorUrl: string | null; provider: string; providerUrl: string | null; license: string | null };
}
```

Errors: `404 DESTINATION_NOT_FOUND` (unknown slug), `400 VALIDATION_ERROR` (unsupported `lang`).

### 5.6 `GET /api/v1/destinations/:slug/weather`

```http
GET /api/v1/destinations/izmir/weather?days=7&units=metric
```

| Parameter | Type | Default | Rules |
|---|---|---|---|
| `days` | integer | `7` | 1–16 (Open-Meteo maximum) |
| `units` | string | `metric` | `metric` \| `imperial` |

```json
{
  "success": true,
  "data": {
    "timezone": "Europe/Istanbul",
    "localTime": "2026-12-12T15:42:00+03:00",
    "current": { "temperature": 14.2, "apparentTemperature": 12.9, "condition": "partly_cloudy", "weatherCode": 2, "windSpeed": 11.5, "isDay": true, "observedAt": "2026-12-12T15:30" },
    "daily": [
      { "date": "2026-12-12", "condition": "rain", "weatherCode": 61, "temperatureMax": 15.1, "temperatureMin": 8.4, "precipitationSum": 3.2, "sunrise": "07:58", "sunset": "17:35" }
    ],
    "units": { "temperature": "°C", "windSpeed": "km/h", "precipitation": "mm" }
  },
  "meta": {
    "cachedAt": "2026-12-12T12:35:10Z",
    "attribution": [ { "provider": "Open-Meteo", "text": "Weather data by Open-Meteo.com", "url": "https://open-meteo.com/", "license": "CC BY 4.0" } ]
  }
}
```

- `condition` is TRIPLY's own enum mapped from WMO codes (`clear`, `partly_cloudy`, `cloudy`,
  `fog`, `drizzle`, `rain`, `snow`, `thunderstorm`). The frontend never parses provider codes.
- Errors: `404 DESTINATION_NOT_FOUND`, `502 UPSTREAM_ERROR` (the frontend hides the widget).

### 5.7 `GET /api/v1/destinations/:slug/places` (existing, extended)

Unchanged parameters (`category`, `sort`, `page`, `limit`) plus:

| Parameter | Type | Default | Description |
|---|---|---|---|
| `include` | string | `curated` | `curated` (DB only) or `curated,nearby` (adds Geoapify results) |

When `nearby` is requested, external results are mapped to the same `Place` DTO with
`source.provider = "openstreetmap"`. They are **not inserted into `places`** until a user adds
one to a trip (data-sourcing §3). Their `id` is then a provider reference
(`"osm:node/123456"`) instead of a UUID; the DTO adds `isSaved: boolean`. ⚠️ This is a
small DTO extension that must be agreed with Person 1.

### 5.8 `GET /api/v1/destinations/:slug/images`

Same `GuideImage[]` as in the guide, paginated (`page`, `limit ≤ 30`). Images come from
`city_images` first; if there are none, one Wikipedia/Commons lead image is returned.

### 5.9 `GET /api/v1/destinations/:slug/foods`

`LocalFood[]` from `local_foods` (country-level + city-level), with `scope: "city" | "country"`.
Database-only, no external dependency.

### 5.10 `GET /api/v1/places/search`

Autocomplete for adding stops and for global city discovery.

```http
GET /api/v1/places/search?q=saat%20kulesi&near=izmir&types=place,city&limit=8
```

| Parameter | Type | Default | Rules |
|---|---|---|---|
| `q` | string | — | Required, 3–100 characters after normalization |
| `near` | string | — | Destination slug used as location bias |
| `lat`, `lng` | number | — | Alternative bias (both or neither) |
| `types` | string | `place,city` | `place`, `city`, `address` |
| `limit` | integer | `8` | 1–10 |

```json
{
  "success": true,
  "data": [
    { "ref": "osm:node/123456", "type": "place", "name": "Saat Kulesi", "category": "attraction", "address": "Konak, İzmir, Türkiye", "latitude": 38.4189, "longitude": 27.1287, "countryCode": "TR", "destinationSlug": "izmir" },
    { "ref": "geonames:311046", "type": "city", "name": "İzmir", "category": null, "address": "İzmir, Türkiye", "latitude": 38.4127, "longitude": 27.1384, "countryCode": "TR", "destinationSlug": "izmir" }
  ],
  "meta": { "attribution": [ { "provider": "Geoapify", "text": "Powered by Geoapify", "url": "https://www.geoapify.com/", "license": null }, { "provider": "OpenStreetMap", "text": "© OpenStreetMap contributors", "url": "https://www.openstreetmap.org/copyright", "license": "ODbL" } ] }
}
```

- `destinationSlug` is set when the result matches a catalog city (by GeoNames ID or by
  proximity, see data-sourcing §5). Otherwise it is `null`.
- The frontend debounces input (≈ 300 ms). The server caches by normalized query and bias.
- Errors: `400 VALIDATION_ERROR`, `429 RATE_LIMITED`, `502 UPSTREAM_ERROR`.
- The GeoNames ID in the example is illustrative and must be verified during implementation.

### 5.11 `POST /api/v1/routes/calculate`

```http
POST /api/v1/routes/calculate
Authorization: Bearer <access token>
Content-Type: application/json

{ "mode": "walk", "waypoints": [ { "latitude": 38.4189, "longitude": 27.1287 }, { "latitude": 38.4192, "longitude": 27.1305 } ] }
```

| Field | Rules |
|---|---|
| `mode` | `walk` \| `drive` \| `bicycle` |
| `waypoints` | 2–25 points, valid coordinate ranges |

```json
{
  "success": true,
  "data": {
    "mode": "walk",
    "distanceMeters": 412,
    "durationSeconds": 330,
    "geometry": { "type": "LineString", "coordinates": [[27.1287, 38.4189], [27.1305, 38.4192]] },
    "legs": [ { "from": 0, "to": 1, "distanceMeters": 412, "durationSeconds": 330 } ],
    "approximate": false,
    "provider": "geoapify"
  },
  "meta": { "attribution": [ { "provider": "Geoapify", "text": "Powered by Geoapify", "url": "https://www.geoapify.com/", "license": null }, { "provider": "OpenStreetMap", "text": "© OpenStreetMap contributors", "url": "https://www.openstreetmap.org/copyright", "license": "ODbL" } ] }
}
```

If every routing provider fails, the response is still `200` with straight-line geometry, a
haversine distance, a speed-based duration estimate and `"approximate": true`.
The example coordinates are illustrative.

### 5.12 `POST /api/v1/routes/optimize`

```http
POST /api/v1/routes/optimize
Authorization: Bearer <access token>

{
  "mode": "walk",
  "stops": [
    { "id": "s1", "latitude": 38.4189, "longitude": 27.1287 },
    { "id": "s2", "latitude": 38.4310, "longitude": 27.1430 },
    { "id": "s3", "latitude": 38.4192, "longitude": 27.1305 }
  ],
  "keepFirst": true,
  "keepLast": false
}
```

| Field | Rules |
|---|---|
| `stops` | 3–25 items; `id` is echoed back (a stop UUID in trip context) |
| `keepFirst` / `keepLast` | Fix the start (e.g. hotel) and/or the end |

```json
{
  "success": true,
  "data": {
    "order": ["s1", "s3", "s2"],
    "totalDurationSeconds": 1460,
    "originalDurationSeconds": 1980,
    "savedSeconds": 520,
    "method": "exact",
    "matrixSource": "geoapify"
  }
}
```

- `method` is `exact` (≤ 8 free stops, full permutation search) or `heuristic` (nearest
  neighbour + 2-opt). `matrixSource` is `geoapify`, `osrm` or `haversine`.
- The result is **a suggestion and is not saved**. A trip-scoped alias
  `POST /trips/:tripId/days/:dayId/optimize` (already planned in the contract) loads the stops,
  checks permissions and calls the same service. The user applies the order with the existing
  reorder endpoint.

### 5.13 `GET /api/v1/currencies/rates`

```http
GET /api/v1/currencies/rates?base=EUR&symbols=TRY,USD,GBP
```

```json
{
  "success": true,
  "data": {
    "base": "EUR",
    "date": "2026-12-11",
    "rates": { "TRY": "38.1234", "USD": "1.0512", "GBP": "0.8301" }
  },
  "meta": { "provider": "frankfurter", "cachedAt": "2026-12-12T09:00:00Z", "attribution": [ { "provider": "Frankfurter", "text": "Rates by Frankfurter", "url": "https://frankfurter.dev/", "license": null } ] }
}
```

- Rates are **decimal strings**, consistent with the money rules (database-architecture §5.15).
  The rate values above are **illustrative, not real**.
- Conversion of trip expense totals happens server-side in a planned
  `GET /trips/:tripId/expenses/summary?currency=TRY` (enhancement phase), labelled
  "approximate, rates of <date>".

### 5.14 New error codes (to add to api-contract §3)

| HTTP | `code` | Meaning |
|---|---|---|
| 502 | `UPSTREAM_ERROR` | All providers for a standalone external endpoint failed or are disabled |
| 429 | `RATE_LIMITED` | TRIPLY's own inbound limit for proxy endpoints was exceeded (`Retry-After` header) |

---

## 6. Creative features

Scores: 1 (low) – 5 (high). For **difficulty** and **API dependency**, *lower is better*.

| Feature | User value | Originality | Difficulty | API dependency | Demo impact | Data / APIs needed |
|---|---|---|---|---|---|---|
| **Digital passport & scratch map** | 4 | 4 | **2** | **1** | **5** | `country_visits` (already designed) + globe |
| **Smart route optimization** | 5 | 3 | 3 | 2 | **5** | Matrix (Geoapify/OSRM) + own solver |
| **Weather-aware itinerary suggestions** | 4 | **5** | 3 | 2 | 4 | Open-Meteo daily forecast + place categories (indoor/outdoor) |
| Smart packing recommendations | 3 | 3 | **2** | 2 | 3 | Same forecast as above + rule list |
| Surprise Me discovery | 3 | 3 | **1** | **1** | 4 | Random featured city (+ optional filters) |
| Destination comparison | 3 | 2 | 2 | 2 | 3 | DB + weather + currency |
| Live travel budget conversion | 3 | 2 | 2 | 2 | 2 | Frankfurter + `expenses` |
| Travel Wrapped | 3 | 4 | 3 | **1** | 4 | Trips, stops, visits (needs real usage history) |

**Recommendation (top 3):**

1. **Digital passport & scratch map.** It needs almost no external API, uses a table already in
   the design and has the strongest visual effect on the 3D globe. The risk is low.
2. **Smart route optimization.** It shows real algorithmic work: an exact solver for small days
   and a heuristic for large ones. The demo is measurable ("saves 9 minutes of walking"). It
   depends on a single matrix call with three fallback levels.
3. **Weather-aware itinerary suggestions**, with packing tips as a cheap add-on. For each trip
   day within the 16-day forecast, it flags outdoor stops (parks, viewpoints) on rainy days and
   suggests swapping them with indoor stops (museums), plus a short packing list
   (umbrella, sunscreen, layers). It is rule-based, explainable and original. The forecast is
   already cached for the weather widget.

*Surprise Me* is a good **bonus** because it costs about one hour of work. Travel Wrapped and
comparison are deferred: Wrapped needs months of real trip data to look good in a demo.

---

## 7. Follow-up changes to existing documents

After approval (not done in this stage):

| Document | Change |
|---|---|
| `api-contract.md` | Add §5.5–§5.14 endpoints, `SectionStatus`, `Attribution`, `GuideImage`, `featured` filter, `include=nearby`, new error codes. |
| `database-architecture.md` | §5.19: replace "REST Countries export" with mledoze/countries + GeoNames. Apply the schema adjustments of data-sourcing §7. §5.9: matrix-based optimization. |
| `backend-roadmap.md` | Insert integration steps (data-sourcing §8) and new decisions D15–D24 (data-sourcing §10). |
| `.env.example` | Optional `GEOAPIFY_API_KEY`, `UNSPLASH_ACCESS_KEY` (curation script only), `EXTERNAL_API_CONTACT` (User-Agent contact). Placeholders only. |
