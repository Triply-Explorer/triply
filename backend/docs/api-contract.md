# TRIPLY — REST API Contract (v1)

| | |
|---|---|
| **Status** | Implemented: health, `GET /destinations`, `GET /destinations/:slug`, `GET /countries`, `GET /destinations/:slug/weather`, `GET /destinations/:slug/guide`, `/random`, `/:slug/images`, `/:slug/places`, `/:slug/time`, `GET /currencies/rates` (see §5.0 for current limits), authentication, profile and favorites (§7), trips and trip destinations (§7.3), local foods (§7.4), digital passport (§7.5). Everything else is a proposal. |
| **Base path** | `/api/v1` |
| **Format** | JSON (UTF-8), `camelCase` field names |
| **Related documents** | [database-architecture.md](database-architecture.md) · [backend-roadmap.md](backend-roadmap.md) |

This contract is the agreement between the backend (Person 2) and the frontend (Person 1).
The **destination endpoints are designed to be a drop-in replacement for the frontend's
temporary 12-city dataset**: the list endpoint returns objects that match the existing
`Destination` interface exactly.

---

## Contents

1. [General conventions](#1-general-conventions)
2. [Response format](#2-response-format)
3. [Error codes](#3-error-codes)
4. [Pagination, sorting, search and filters](#4-pagination-sorting-search-and-filters)
5. [Priority endpoints: Destination Catalog](#5-priority-endpoints-destination-catalog)
6. [DTO reference](#6-dto-reference)
7. [Authentication](#7-authentication)
8. [Planned endpoints overview](#8-planned-endpoints-overview)
9. [Frontend migration notes](#9-frontend-migration-notes)

---

## 1. General conventions

| Topic | Rule |
|---|---|
| Versioning | All endpoints live under `/api/v1`. Breaking changes require `/api/v2`; adding optional fields is not breaking. |
| Field names | `camelCase` in JSON (`countryCode`), `snake_case` only inside the database. |
| Identifiers | Destinations: **slug** (`izmir`). Countries: **ISO 3166-1 alpha-2**, upper case (`TR`). Everything else: UUID strings. |
| Dates | `YYYY-MM-DD` for calendar dates (`2026-07-14`). |
| Times | `HH:mm` local wall-clock time (`09:30`). |
| Instants | ISO 8601 in UTC (`2026-12-12T14:07:10.224Z`). |
| Money | Amount as a **decimal string** + ISO 4217 code: `{ "amount": "125.50", "currency": "EUR" }`. Never a JSON number. |
| Nullable fields | Always present, with `null` when empty (never omitted), so frontend types are predictable. |
| Request bodies | `Content-Type: application/json`, maximum 100 kb (photo upload uses `multipart/form-data`). |
| Unknown query parameters | Ignored. Invalid values of known parameters → `400 VALIDATION_ERROR`. |
| Caching | Public catalog responses send `Cache-Control: public, max-age=300`. Authenticated responses send `Cache-Control: no-store`. |

---

## 2. Response format

Every response has a boolean `success` field, which matches the backend's existing health
endpoints.

### 2.1 Success: single resource

```json
{
  "success": true,
  "data": { "id": "izmir", "name": "Izmir" }
}
```

### 2.2 Success: collection

```json
{
  "success": true,
  "data": [ { "id": "izmir" }, { "id": "istanbul" } ],
  "meta": {
    "page": 1,
    "limit": 20,
    "total": 12,
    "totalPages": 1
  }
}
```

- `message` is optional on success. Read endpoints omit it; create/update/delete
  endpoints and health checks include a short human-readable message.
- `201 Created` is returned for successful creation; `204 No Content` (empty body) for
  successful deletion.

### 2.3 Error

```json
{
  "success": false,
  "message": "Destination not found",
  "code": "DESTINATION_NOT_FOUND"
}
```

Validation errors add a `details` array with one entry per invalid field:

```json
{
  "success": false,
  "message": "Invalid query parameters",
  "code": "VALIDATION_ERROR",
  "details": [
    { "field": "limit", "message": "Must be an integer between 1 and 100" },
    { "field": "country", "message": "Must be a two-letter ISO country code" }
  ]
}
```

| Field | Type | Notes |
|---|---|---|
| `success` | `false` | Always present |
| `message` | `string` | Human-readable, safe to show; never contains internal details |
| `code` | `string` | **Machine-readable** — the frontend should branch on this, not on `message` |
| `details` | `array` | Only for `VALIDATION_ERROR` |

> **Compatibility:** today's error responses contain `success` and `message` only.
> Adding `code` is backward compatible. Stack traces are never returned in production
> (already implemented).

---

## 3. Error codes

| HTTP | `code` | When |
|---|---|---|
| 400 | `VALIDATION_ERROR` | Invalid query parameters, path parameters or body |
| 400 | `MALFORMED_JSON` | Request body is not valid JSON |
| 4xx | `BAD_REQUEST` | Other client errors raised by the HTTP layer |
| 401 | `UNAUTHENTICATED` | Missing, invalid or expired access token |
| 401 | `INVALID_CREDENTIALS` | Wrong e-mail or password at login |
| 403 | `FORBIDDEN` | Signed in and a trip member, but the role does not allow the action (e.g. viewer edits); or an `/auth` request failed the CSRF origin check |
| 404 | `ROUTE_NOT_FOUND` | No such endpoint |
| 404 | `DESTINATION_NOT_FOUND` | Unknown destination slug |
| 404 | `COUNTRY_NOT_FOUND` | Unknown country code |
| 404 | `RESOURCE_NOT_FOUND` | Trip, stop, expense … does not exist **or the user may not see it** |
| 404 | `SHARE_LINK_NOT_FOUND` | Unknown, revoked or expired share link (deliberately indistinguishable) |
| 409 | `EMAIL_ALREADY_REGISTERED` | Registration with an existing e-mail |
| 409 | `CONFLICT` | Duplicate or conflicting state (e.g. already a member) |
| 410 | `INVITATION_EXPIRED` | Invitation is past `expiresAt` |
| 410 | `INVITATION_NOT_PENDING` | Invitation already accepted, declined or revoked |
| 413 | `PAYLOAD_TOO_LARGE` | Body or upload over the size limit |
| 415 | `UNSUPPORTED_MEDIA_TYPE` | Photo is not JPEG, PNG or WebP |
| 429 | `RATE_LIMITED` | Too many requests (login, registration, search proxy) |
| 500 | `INTERNAL_ERROR` | Unexpected server error |
| 502 | `UPSTREAM_ERROR` | External provider (weather, places, exchange rates) failed |
| 503 | `DATABASE_UNAVAILABLE` | Database not reachable |
| 503 | `SERVICE_NOT_CONFIGURED` | The provider key is not configured on the server (places) |

**Privacy rule:** for a trip the user cannot access, the API answers `404 RESOURCE_NOT_FOUND`,
never `403`, so the existence of other people's trips cannot be detected.

---

## 4. Pagination, sorting, search and filters

### 4.1 Pagination

| Parameter | Type | Default | Rules |
|---|---|---|---|
| `page` | integer | `1` | ≥ 1 |
| `limit` | integer | `20` | 1–100 |

`meta.total` is the number of matching items; `meta.totalPages = ceil(total / limit)`.
A page beyond the end returns `data: []` with status `200`.

Page-based pagination was chosen over cursors because catalog lists are small and
mostly static, and it maps directly to numbered pages in the UI.

### 4.2 Sorting

`sort` takes a field name; a leading `-` means descending. Ties are always broken by
slug/ID so the order is stable across pages.

### 4.3 Search normalization

The `q` parameter is normalized **exactly like the frontend does**, then matched as a
substring:

| Step | Example |
|---|---|
| Unicode decomposition + remove accents | `Zürich` → `zurich`, `São Paulo` → `sao paulo` |
| Turkish letters | `İzmir` → `izmir`, `IZMIR` → `izmir`, `ısparta` → `isparta` |
| Lower-case | `NEW YORK` → `new york` |
| Trim and collapse whitespace | `"  new    york "` → `new york` |

Rules:

- Max length 100 characters; an empty or whitespace-only `q` is ignored (no filter).
- Destinations match on city name, local name **or** country name (`q=turkey` returns
  Turkish cities; `q=istanbul` returns Istanbul).
- Search and filters combine with **AND**: `q=an&country=TR` → Turkish cities containing "an".

---

## 5. Priority endpoints: Destination Catalog

### 5.0 Implementation status

`GET /destinations`, `GET /destinations/:slug` and `GET /countries` are implemented
(`src/routes`, `src/controllers`, `src/services`, `src/validators`). Until the deferred
columns exist (database-architecture.md §4.2), these parts of the contract are limited:

| Contract item | Current behaviour |
|---|---|
| `GET /destinations?featured=true\|false` | Supported (`cities.is_featured`: the 12 curated destinations) |
| `GET /destinations?sort=-population\|population` | Supported; unknown population last, then name, then slug |
| `GET /countries?continent=` | Supported (`countries.continent`, GeoNames) |
| `DestinationDetail.images` / `localFoods` | `[]` / `[]` (use `/destinations/:slug/images`) |
| Catalog size | ≈ 5,900 GeoNames cities (see `prisma/seed-data/SOURCES.md`). Verified city subdivisions are excluded; some districts without verification remain (e.g. Istanbul's Fatih) |
| `GET /countries?hasDestinations=false` | Same as omitting the parameter (no filter) |
| `q=turkey`, `q=usa`, `q=uk` … | Country aliases (`src/utils/countryAliases.ts`): an exact alias, or its first ≥ 4 characters, also matches that country (Turkey → Türkiye, USA/America → United States, UK/Britain/England → United Kingdom, Holland → Netherlands …). Applies to `/destinations` and `/countries`. |

Sorting uses the normalized `search_name` (collation `"C"`), so the order is accent-insensitive
and identical on every PostgreSQL installation; the slug (countries: code) breaks ties.

All four endpoints are **public** (no authentication; available in guest mode).

### 5.1 `GET /api/v1/destinations`

List and search destinations (cities).

| Query parameter | Type | Default | Description |
|---|---|---|---|
| `q` | string | — | Search text (§4.3) |
| `country` | string | — | ISO alpha-2 code, case-insensitive (`tr`, `TR`) |
| `continent` | string | — | `africa`, `antarctica`, `asia`, `europe`, `north-america`, `oceania`, `south-america` |
| `featured` | boolean | — | `true` → only featured destinations |
| `sort` | string | `name` | `name`, `-name`, `-population`, `population`, `country` |
| `page` | integer | `1` | §4.1 |
| `limit` | integer | `20` | §4.1 (max 100) |

When `q` is given and `sort` is not, names that **start with** the search text are listed
first, then other matches alphabetically.

A valid but unknown country code is not an error: it simply returns an empty list.

**Response `200`** — `data` is `Destination[]` (§6.1):

```http
GET /api/v1/destinations?q=izm&country=TR
```

```json
{
  "success": true,
  "data": [
    {
      "id": "izmir",
      "name": "Izmir",
      "country": "Türkiye",
      "countryCode": "TR",
      "continent": "Asia",
      "latitude": 38.4237,
      "longitude": 27.1428,
      "description": "Türkiye's Aegean pearl, known for its seafront promenade, Kemeraltı bazaar and boyoz."
    }
  ],
  "meta": { "page": 1, "limit": 20, "total": 1, "totalPages": 1 }
}
```

**Errors:** `400 VALIDATION_ERROR` (e.g. `limit=500`, `country=TUR`, `continent=mars`).

### 5.2 `GET /api/v1/destinations/:slug`

Full destination detail for the detail panel.

| Path parameter | Rules |
|---|---|
| `slug` | Lower-case slug (`^[a-z0-9]+(-[a-z0-9]+)*$`). Anything else → `404` |

**Response `200`** — `data` is `DestinationDetail` (§6.2), a superset of `Destination`:

```json
{
  "success": true,
  "data": {
    "id": "new-york",
    "name": "New York",
    "country": "United States",
    "countryCode": "US",
    "continent": "North America",
    "latitude": 40.7128,
    "longitude": -74.006,
    "description": "The city that never sleeps: Central Park, Broadway and world-class museums.",
    "localName": null,
    "adminRegion": "New York",
    "timezone": "America/New_York",
    "population": 8336817,
    "images": [
      {
        "url": "https://upload.wikimedia.org/…/Manhattan_skyline.jpg",
        "altText": "Manhattan skyline at dusk",
        "attribution": "Photo: Jane Doe",
        "license": "CC BY-SA 4.0",
        "sourceUrl": "https://commons.wikimedia.org/wiki/File:…"
      }
    ],
    "localFoods": [
      {
        "id": "5f0c1a7e-3d2b-4c55-9a1e-2b7f9d1e8c40",
        "name": "New York-style pizza",
        "description": "Large, thin, foldable slices.",
        "imageUrl": null,
        "imageAttribution": null
      }
    ]
  }
}
```

The current local time is computed by the frontend from `timezone`
(`Intl.DateTimeFormat` with `timeZone`), so it never goes stale. Weather comes from a
separate endpoint (§8) so a slow weather provider cannot delay the detail panel.

**Errors:** `404 DESTINATION_NOT_FOUND`.

### 5.3 `GET /api/v1/countries`

Countries for the filter dropdown and country exploration. The full list is about 250
rows, so it is returned **without pagination**.

| Query parameter | Type | Default | Description |
|---|---|---|---|
| `q` | string | — | Search by country name (§4.3) |
| `continent` | string | — | Same values as for destinations (filters by the country's primary continent) |
| `hasDestinations` | boolean | — | `true` → only countries with at least one destination (recommended for the filter dropdown) |
| `sort` | string | `name` | `name`, `-destinationCount` |

**Response `200`** — `data` is `Country[]` (§6.3):

```json
{
  "success": true,
  "data": [
    { "code": "FR", "name": "France", "continent": "Europe", "destinationCount": 1, "capital": "Paris",
      "currency": { "code": "EUR", "name": "Euro" }, "languages": ["fr-FR", "frp", "br", "co", "ca", "eu", "oc"], "flagEmoji": "🇫🇷" }
  ],
  "meta": { "total": 1 }
}
```

**Errors:** `400 VALIDATION_ERROR`.

### 5.4 `GET /api/v1/destinations/:slug/places`

**Implemented** with Geoapify Places (OpenStreetMap data) around the city coordinates, nearest first.

| Query parameter | Type | Default | Description |
|---|---|---|---|
| `category` | string | `attraction,cafe,museum,restaurant` | `attraction`, `museum`, `restaurant`, `cafe`, `historic`, `nature`; comma-separated (`restaurant,cafe`), case-insensitive. `historic` and `nature` are only returned when named. |
| `radius` | integer | `5000` | Metres around the city centre, 500–20000 |
| `limit` | integer | `20` | 1–50 |
| `expand` | string | — | `area` (additive, optional): also search the destination's whole city / province for sights, see below |

Geoapify keys: attraction → `tourism.attraction,tourism.sights`, museum → `entertainment.museum`,
restaurant → `catering.restaurant`, cafe → `catering.cafe`, historic → `heritage`, `building.historic`,
`tourism.sights.{archaeological_site,castle,city_gate,fort,memorial,monastery,place_of_worship,ruines,tower}`,
nature → `natural`, `national_park`, `beach`.
A place matching several is classified museum → historic → nature → cafe → restaurant → attraction. Only named places are requested (`conditions=named`).
`park`, `nightlife`, `shopping`, `other`, `sort` and `page` are not supported yet (`400`).

**Response `200`** — `data` is `Place[]` (§6.4):

```json
{
  "success": true,
  "data": [
    {
      "id": "51a3…",
      "name": "Saat Kulesi",
      "category": "attraction",
      "description": null,
      "address": "Saat Kulesi, Konak, İzmir, Türkiye",
      "latitude": 38.4189,
      "longitude": 27.1287,
      "distance": 512,
      "source": { "provider": "openstreetmap", "attribution": "© OpenStreetMap contributors" }
    }
  ],
  "meta": {
    "categories": ["attraction", "cafe", "museum", "restaurant"],
    "radius": 5000, "limit": 20, "count": 1,
    "attribution": [
      { "provider": "OpenStreetMap", "text": "© OpenStreetMap contributors", "url": "https://www.openstreetmap.org/copyright", "license": "ODbL 1.0", "licenseUrl": "https://opendatacommons.org/licenses/odbl/1-0/" },
      { "provider": "Geoapify", "text": "Powered by Geoapify", "url": "https://www.geoapify.com/", "license": null, "licenseUrl": null }
    ]
  }
}
```

`meta.attribution` **must be displayed** (OSM always; Geoapify on the free plan). `name` is the English OSM name (`name:en`) when available, otherwise the local name;
`localName` holds the local name when it differs (additive field). `id` is the
Geoapify `place_id` (not a UUID). Cached 24 h (max 500 entries), 8 s timeout (dense cities are slow).

Every answer: places marked closed in OSM (`disused:*`, `was:*`, `abandoned:*`, past `end_date`,
`opening_hours=closed|off`) are left out; a "café" whose OSM `cuisine` is a meal (kebab, burger,
pizza, …) is not listed among cafés; the same place is listed once (same Wikidata item or
Wikipedia article, or the same name within 300 m).

**`expand=area`** (additive). Without it the answer is exactly as above, nearest first. With it:
- The nearby search answers at once. For `museum`, `historic`, `nature` and `attraction`, unless the nearby
  list already holds `limit` places with a Wikipedia article / Wikidata item, the backend also
  searches the destination's administrative area in the background: the smallest OSM boundary
  (admin_level ≥ 4) named like the city (Aydın → Aydın province, Nazilli → Nazilli district,
  Paris → the commune; a Turkish provincial centre named apart from its province, such as
  Antakya, stands for the province), via the Geoapify Boundaries API, up to 100 places, 30 s
  timeout. Boundaries are cached 30 days, area results 24 h, a failure 1 h.
- Order: places with a Wikipedia article, then with a Wikidata item, then the rest, each by
  distance from the city centre (area places can be far: Aphrodisias is ~78 km from Aydın).
- `meta.area`: `"pending"` (area search running: ask again in a few seconds; sent with
  `Cache-Control: no-store`), `"complete"` (merged, or not needed), `"unavailable"` (failed,
  no matching boundary, or a category that is never widened: restaurants and cafés).
  `meta.areaName`: the area's name once merged (`"Aydın"`), otherwise `null`.

**Errors:** `404 DESTINATION_NOT_FOUND`, `400 VALIDATION_ERROR`, `502 UPSTREAM_ERROR`,
`503 SERVICE_NOT_CONFIGURED` (no `GEOAPIFY_API_KEY`).

### 5.5 `GET /api/v1/countries/:code`

**Implemented.** 🔓 Country guide from the database only (public catalog cache headers).
`code` is a two-letter ISO code, any case (`400` otherwise); unknown → `404 COUNTRY_NOT_FOUND`.
`data` is a `Country` (§5.3) plus:

```ts
topDestinations: { id: string; name: string; population: number | null; isCapital: boolean;
                   isFeatured: boolean; latitude: number; longitude: number }[]   // ≤ 12, largest first
localFoods: { id: string; name: string; description: string;
              city: { id: string; name: string } | null; sourceUrl: string | null }[] // country dishes first
```

---

## 6. DTO reference

TypeScript definitions the frontend can copy. Optional future fields will only ever be
**added**, never renamed or removed, within `v1`.

### 6.1 `Destination` (unchanged frontend interface)

```ts
interface Destination {
  id: string;          // city slug, e.g. "izmir"
  name: string;        // English display name
  country: string;     // country name, e.g. "Türkiye"
  countryCode: string; // ISO 3166-1 alpha-2, upper case, e.g. "TR"
  continent: string;   // "Africa" | "Antarctica" | "Asia" | "Europe" | "North America" | "Oceania" | "South America"
  latitude: number;
  longitude: number;
  description: string; // always a non-empty string, never null
}
```

| Field | Database source |
|---|---|
| `id` | `cities.slug` |
| `name` | `cities.name` |
| `country` | `countries.name` (joined) |
| `countryCode` | `cities.country_code` |
| `continent` | `cities.continent` enum converted to a label (table below) |
| `latitude`, `longitude` | `cities.latitude`, `cities.longitude` |
| `description` | `cities.description`; when it is NULL, a generated sentence: `"<name> is a city in <country>."` |

**Continent labels** (D11). The frontend confirmed six labels in Stage 8:

| PostgreSQL enum (`continent`) | Public label | `continent` query value | Frontend status |
|---|---|---|---|
| `AFRICA` | `Africa` | `africa` | ✅ confirmed |
| `ASIA` | `Asia` | `asia` | ✅ confirmed |
| `EUROPE` | `Europe` | `europe` | ✅ confirmed |
| `NORTH_AMERICA` | `North America` | `north-america` | ✅ confirmed |
| `OCEANIA` | `Oceania` | `oceania` | ✅ confirmed |
| `SOUTH_AMERICA` | `South America` | `south-america` | ✅ confirmed |
| `ANTARCTICA` | `Antarctica` | `antarctica` | ⚠️ not in the frontend list |

`ANTARCTICA` exists in the enum for completeness, but no current destination uses it.
Agree with the frontend that it may receive `Antarctica` before any such city is seeded.

### 6.2 `DestinationDetail`

```ts
interface DestinationDetail extends Destination {
  localName: string | null;   // e.g. "İzmir"
  adminRegion: string | null; // state / province
  timezone: string;           // IANA, e.g. "Europe/Istanbul"
  population: number | null;  // GeoNames
  isCapital: boolean;         // national capital (GeoNames PPLC)
  isFeatured: boolean;        // one of the 12 curated destinations
  images: CityImage[];        // ordered
  localFoods: LocalFood[];
}

interface CityImage {
  url: string;
  altText: string;
  attribution: string | null;
  license: string | null;
  sourceUrl: string | null;
}

interface LocalFood {
  id: string;
  name: string;
  description: string;
  imageUrl: string | null;
  imageAttribution: string | null;
}
```

### 6.3 `Country`

```ts
interface Country {
  code: string;             // "TR"
  name: string;             // "Türkiye"
  continent: string | null; // primary continent label (GeoNames)
  destinationCount: number; // number of destinations in the catalog
  capital: string | null;   // "Ankara"
  currency: { code: string; name: string | null } | null; // ISO 4217, { "code": "TRY", "name": "Lira" }
  languages: string[];      // GeoNames tags, most used first: ["tr-TR", "ku", ...]
  flagEmoji: string | null; // computed from code: "🇹🇷"
}
```

### 6.4 `Place`

```ts
type PlaceCategory =
  | 'attraction' | 'museum' | 'park' | 'restaurant'
  | 'cafe' | 'nightlife' | 'shopping' | 'other';

interface Place {
  id: string; // UUID for curated places; Geoapify place_id for openstreetmap places
  name: string;
  category: PlaceCategory;
  description: string | null;
  address: string | null;
  latitude: number;
  longitude: number;
  distance?: number; // metres from the city centre (provider places)
  source: {
    provider: 'triply' | 'openstreetmap' | 'geonames' | 'wikidata';
    attribution: string | null;
  };
}
```

### 6.5 Shared envelope types

```ts
interface ApiSuccess<T, M = undefined> {
  success: true;
  message?: string;
  data: T;
  meta?: M;
}

interface PageMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

interface ApiError {
  success: false;
  message: string;
  code: string;
  details?: { field: string; message: string }[];
}
```

---

## 7. Authentication

**Implemented.** Code: `src/auth/`, `src/services/auth.service.ts`, `src/middleware/{requireAuth,csrf,rateLimit}.ts`.

| Item | Design |
|---|---|
| Passwords | Argon2id (19 MiB, t=2, p=1; OWASP baseline), 8–128 characters. Unknown e-mails take as long as wrong passwords. |
| Access token | HS256 JWT (`iss=triply-api`, `aud=triply-web`, `sub`=user id, `ver`=`users.token_version`), **15 minutes**, sent as `Authorization: Bearer <token>`. Keep it in memory, not in `localStorage`. |
| Refresh token | 256 random bits in the **HttpOnly** cookie `triply_refresh` (`Path=/api/v1/auth`, 30 days, `SameSite=Lax` by default, `Secure` in production and with `SameSite=None`). Only its SHA-256 is stored. Never in a response body. |
| Rotation | Every `POST /auth/refresh` revokes the presented token and issues a new one (same *family*). |
| Reuse detection | Presenting an already rotated token revokes the whole family: the thief and the victim must sign in again. Two parallel refreshes with one token count as reuse, so the frontend must run **one refresh at a time** (single-flight). |
| Invalidation | Password change and `logout-all` increment `users.token_version`: every access token issued before is rejected immediately (each authenticated request checks it), and all refresh tokens are revoked. |
| CSRF | All `/auth/*` requests must send `Origin` (or `Referer`) equal to a `CLIENT_URL` origin **and** `X-Requested-With: XMLHttpRequest`; otherwise `403 FORBIDDEN`. Endpoints using only the Bearer header are not CSRF-prone. |
| Rate limiting | Per IP, 15-minute window: register/login/password change 10, refresh/logout 60 (`AUTH_RATE_LIMIT_MAX`). `429 RATE_LIMITED` with `RateLimit` headers. In-memory: one API process. |
| Caching | Every authenticated or auth response sends `Cache-Control: no-store`. |
| Not configured | Without `JWT_ACCESS_SECRET`, auth endpoints answer `503 SERVICE_NOT_CONFIGURED`. |

| Endpoint group | Authentication |
|---|---|
| Health, destinations, countries, currencies, weather, guide, places, images, time | **Public** (guest mode), unchanged |
| `/auth/register`, `/auth/login`, `/auth/refresh`, `/auth/logout` | Public, CSRF-checked, rate-limited |
| `/auth/logout-all`, `/users/me…`, `/favorites…` | **Signed in** (Bearer); `401 UNAUTHENTICATED` otherwise |

### 7.1 Flow

1. `POST /auth/register` or `/auth/login` → `{ accessToken, tokenType, expiresIn, user }` + refresh cookie.
2. Call personal endpoints with `Authorization: Bearer <accessToken>`.
3. On `401 UNAUTHENTICATED` (or shortly before `expiresIn`), call `POST /auth/refresh` once
   (`credentials: 'include'`), then retry. A `401` from refresh means: show the login screen.
4. On page load, call `/auth/refresh` to restore the session from the cookie.
5. `POST /auth/logout` ends this device; `POST /auth/logout-all` ends every device.

### 7.2 Endpoints

All bodies are JSON; unknown fields → `400 VALIDATION_ERROR`. Passwords are never echoed.

| Method & path | Body | Success | Errors |
|---|---|---|---|
| `POST /auth/register` | `{ email, password, displayName }` | `201` `AuthSession` + cookie | `400`, `403`, `409 EMAIL_ALREADY_REGISTERED`, `429` |
| `POST /auth/login` | `{ email, password }` | `200` `AuthSession` + cookie | `400`, `401 INVALID_CREDENTIALS`, `403`, `429` |
| `POST /auth/refresh` | — (cookie) | `200` `AuthSession` + new cookie | `401 UNAUTHENTICATED` (cookie cleared), `403`, `429` |
| `POST /auth/logout` | — (cookie) | `204`, cookie cleared (idempotent) | `403`, `429` |
| `POST /auth/logout-all` | — (Bearer) | `204`, cookie cleared | `401`, `403`, `429` |
| `GET /users/me` | — | `200` `UserProfile` | `401` |
| `PATCH /users/me` | any of `displayName` (1–50), `avatarUrl` (https URL ≤ 2048 or `null`), `bio` (≤ 500 or `null`/`""`), `homeCountryCode` (known ISO alpha-2 or `null`), `preferredCurrency` (ISO 4217 or `null`) | `200` `UserProfile` | `400`, `401` |
| `PATCH /users/me/password` | `{ currentPassword, newPassword }` | `204`; **all sessions end**, sign in again | `400` (wrong current password: `details[0].field = "currentPassword"`), `401`, `429` |
| `GET /favorites?page=&limit=` | — | `200` `Destination[]` (§6.1), newest first, `meta` = page meta (§4) | `400`, `401` |
| `PUT /favorites/:slug` | — | `201` added / `200` already a favorite; `data` = `Destination` | `401`, `404 DESTINATION_NOT_FOUND` |
| `DELETE /favorites/:slug` | — | `204` (also when it was not a favorite) | `401`, `404 DESTINATION_NOT_FOUND` |

E-mails are trimmed and lower-cased; the e-mail cannot be changed yet (no verification flow).
Favorites always belong to the token's user; there is no user id in any path.

```ts
interface UserProfile {
  id: string;                       // UUID
  email: string;
  displayName: string;
  avatarUrl: string | null;
  bio: string | null;
  homeCountryCode: string | null;   // "TR"
  preferredCurrency: string | null; // "TRY"
  createdAt: string;                // ISO 8601
  updatedAt: string;
}

interface AuthSession {
  accessToken: string;
  tokenType: 'Bearer';
  expiresIn: number;                // seconds
  user: UserProfile;
}
```

> Cookie note: in development the frontend (`localhost:5173`) and API (`localhost:5000`)
> are *same-site*, so `SameSite=Lax` works. If they are deployed on different sites, set
> `AUTH_COOKIE_SAMESITE=none` (the cookie becomes `Secure`, HTTPS required). Deploying both
> under one site is simpler.

### 7.3 Trips (My Trips, Plan a Trip, Add to Trip)

**Implemented.** Code: `src/{routes,controllers,services,validators,types}/trip*`, migration
`20261215120000_trips`. Every endpoint requires `Authorization: Bearer <accessToken>` and
answers `Cache-Control: no-store`. A trip is visible only to its owner and, once shared, to its
travellers (§7.8): a trip the user does not travel on answers exactly like a missing one
(`404 RESOURCE_NOT_FOUND`). On a shared trip, `PUT`/`PATCH` and the destination endpoints
need role owner or editor, and `DELETE /trips/:tripId` role owner; otherwise `403 FORBIDDEN`. There is no user id in any path
or body; `id`, `userId`, `createdAt` and `updatedAt` cannot be sent (strict bodies).

| Method & path | Body | Success | Errors |
|---|---|---|---|
| `GET /trips?page=&limit=` | — | `200` `Trip[]` ordered by `startDate`, then `id` (oldest first); `[]` when there are none; `meta` = page meta (§4, default `limit` 20, max 100) | `400`, `401` |
| `POST /trips` | `{ name, startDate, endDate, coverImageUrl?, cityIds? }` | `201` `Trip` | `400`, `401`, `404 DESTINATION_NOT_FOUND` |
| `GET /trips/:tripId` | — | `200` `Trip` | `400`, `401`, `404 RESOURCE_NOT_FOUND` |
| `PUT /trips/:tripId` (also `PATCH`) | any of `name`, `startDate`, `endDate`, `coverImageUrl` | `200` `Trip`; destinations unchanged | `400`, `401`, `404 RESOURCE_NOT_FOUND` |
| `DELETE /trips/:tripId` | — | `204`, empty body | `400`, `401`, `404 RESOURCE_NOT_FOUND` |
| `POST /trips/:tripId/destinations` | `{ cityId }` | `201` `TripDestination` | `400`, `401`, `404 RESOURCE_NOT_FOUND` (trip), `404 DESTINATION_NOT_FOUND` (city), `409 CONFLICT` (already in the trip) |
| `DELETE /trips/:tripId/destinations/:destinationId` | — | `204`, empty body | `400`, `401`, `404 RESOURCE_NOT_FOUND` (trip, or a link that is not in this trip) |

**Field rules** (`400 VALIDATION_ERROR` with `details[].field`):

| Field | Rule |
|---|---|
| `name` | Trimmed, 1–120 characters, not whitespace-only, no control characters |
| `startDate`, `endDate` | Real calendar dates `YYYY-MM-DD` (years 1900–2999); `endDate >= startDate`, so a one-day trip is allowed. On `PUT` with one date, it is checked against the stored other date. |
| `coverImageUrl` | `https://` URL, at most 2048 characters, or `null` (`""` also clears it). Only stored; the server never downloads it. |
| `cityIds` | Optional list of Destination ids (slugs, §1), at most 50, no duplicates, kept in the given order. If one is unknown, nothing is created (one transaction). |
| `cityId` | One Destination id (slug). A badly formed id → `400`; a well-formed unknown one → `404 DESTINATION_NOT_FOUND`. |
| `:tripId`, `:destinationId` | UUIDs; anything else → `400 VALIDATION_ERROR` |

**Behaviour**

- `destinations` are in the order they were added (`addedAt`, then `id`).
- Adding or removing a destination refreshes the trip's `updatedAt` in the same transaction.
  Concurrent identical adds: exactly one `201`, the others `409 CONFLICT` (row lock on the
  trip plus `UNIQUE (trip_id, city_id)`).
- `:destinationId` is the trip–city link `id` from `destinations[].id`, not the city slug.
- Deleting a trip deletes only its links; cities, favorites and other trips stay. Removing a
  favorite does not touch trips. A city that is part of a trip cannot be deleted from the
  catalog.
- Dashboard: an *ongoing* trip has `startDate <= today <= endDate`, an *upcoming* one
  `startDate > today`. The client decides with the user's local date (no `status` field, so the
  API does not depend on the server's time zone).
- `imageUrl` is always `null` for now (no stored city photo; listing never calls Unsplash).
  Use `GET /destinations/:slug/images` on detail pages.

```ts
interface Trip {
  id: string;                       // UUID
  name: string;
  startDate: string;                // "2027-05-06"
  endDate: string;                  // "2027-05-11"
  coverImageUrl: string | null;
  destinations: TripDestination[];  // order of addition
  createdAt: string;                // ISO 8601 UTC
  updatedAt: string;
  role: 'OWNER' | 'EDITOR' | 'VIEWER';  // the signed-in user's role (§7.8)
}

interface TripDestination {
  id: string;                       // UUID of the trip–city link (use it to remove the city)
  cityId: string;                   // Destination id (slug), e.g. "budapest"
  name: string;
  country: string;
  countryCode: string;
  continent: string;                // "Europe"
  latitude: number;
  longitude: number;
  imageUrl: string | null;          // always null for now
  addedAt: string;                  // ISO 8601 UTC
}
```

Example: create, add Vienna, remove only Vienna.

```http
POST /api/v1/trips
{ "name": "Budapeşte gezisi", "startDate": "2027-05-06", "endDate": "2027-05-11",
  "coverImageUrl": null, "cityIds": ["budapest"] }

201 Created
{ "success": true, "message": "Trip created",
  "data": { "id": "3f0e9c7a-…", "name": "Budapeşte gezisi",
            "startDate": "2027-05-06", "endDate": "2027-05-11", "coverImageUrl": null,
            "destinations": [ { "id": "8a41…", "cityId": "budapest", "name": "Budapest",
                                "country": "Hungary", "countryCode": "HU", "continent": "Europe",
                                "latitude": 47.49, "longitude": 19.04, "imageUrl": null,
                                "addedAt": "2026-12-13T18:30:00.000Z" } ],
            "createdAt": "2026-12-13T18:30:00.000Z", "updatedAt": "2026-12-13T18:30:00.000Z" } }

POST /api/v1/trips/3f0e9c7a-…/destinations
{ "cityId": "vienna" }

201 Created
{ "success": true, "message": "Destination added to trip",
  "data": { "id": "c2d7…", "cityId": "vienna", "name": "Vienna", "country": "Austria", … } }

DELETE /api/v1/trips/3f0e9c7a-…/destinations/c2d7…
204 No Content

POST /api/v1/trips/3f0e9c7a-…/destinations      (Budapest again)
409 Conflict
{ "success": false, "message": "This destination is already in the trip", "code": "CONFLICT" }
```

> Mapping to the 13 December backend task sheet: paths are under `/api/v1`; trip and link ids
> are UUIDs (project standard) instead of integers; `cityIds`/`cityId` are Destination slugs
> (the public city id since §1); every response uses the `{ success, data }` envelope (§2);
> errors use `RESOURCE_NOT_FOUND` / `DESTINATION_NOT_FOUND` / `CONFLICT` (§3).

### 7.4 Local foods

**Implemented.** `GET /destinations/:slug/foods` (🔓, `Cache-Control: public, max-age=300`).
Curated dishes from `local_foods` and their links in `local_food_places` (seeded from
`prisma/seed-data/local-foods.json`; `npm run db:seed -- --apply` applies them after the
catalog). Database only, no external call.

- `scope: "city"`: linked to this city only (`local_foods.city_id`, or a `local_food_places` row
  without `covers_region`), e.g. Nazilli pidesi in Nazilli.
- `scope: "region"` (additive value): linked with `covers_region` to a city of the same country and
  the same `admin_region`, that city included (in Türkiye: the province). Aydın inciri is
  "region" in Aydın and in Nazilli, and absent from İzmir. `region` then holds the region's
  name without GeoNames' " Province" suffix (`"Aydın"`, `"İzmir"`); the client words the label
  ("From Aydın Province").
- `scope: "country"`: linked to no city at all.
- Order: dishes featured for this destination first, by `featuredRank` (1 = most famous); then
  city, region, country, each by name. A dish linked only to other cities or regions is not
  listed.
- `featuredRank` (additive): from `local_food_places.featured_rank` on the link between the dish and
  this very city (a rank on Aydın's link does not reorder Nazilli, which has its own links). `null`
  when not featured (and for every dish until migration `20261220120000_local_food_featured_rank`
  is applied; the endpoint works with or without it).
- `[]` when nothing is curated for the country yet; `404 DESTINATION_NOT_FOUND` for an unknown
  slug.

```ts
interface DestinationFood {
  id: string;                 // UUID
  name: string;               // "Boyoz"
  description: string;        // written by the team
  scope: 'city' | 'region' | 'country';
  region: string | null;      // "Aydın" when scope is "region", otherwise null (additive)
  sourceUrl: string | null;   // registry record (ci.turkpatent.gov.tr) or article; older dishes:
                              // an English Wikipedia lookup
  imageUrl: string | null;    // a Wikimedia Commons file (upload.wikimedia.org) or null
  imageAttribution: string | null; // "Author · Licence · Wikimedia Commons" when imageUrl is set
  featuredRank: number | null;  // 1 = the destination's most famous dish or product (additive)
}
```

### 7.5 Digital passport (stamps and scratch map)

**Implemented.** One stamp per visited country (`country_visits`, primary key
`(user_id, country_code)`). All endpoints 🔐 Bearer, `Cache-Control: no-store`, always the
token's user.

| Method & path | Body | Success | Errors |
|---|---|---|---|
| `GET /users/me/passport` | — | `200` `Passport` | `401` |
| `PUT /users/me/passport/:countryCode` | optional `{ firstVisitedOn }` (`YYYY-MM-DD`, not in the future, or `null` to clear) | `201` stamped / `200` already stamped; `data` = `Passport` | `400`, `401`, `404 COUNTRY_NOT_FOUND` |
| `DELETE /users/me/passport/:countryCode` | — | `204` (also when it was not stamped) | `401`, `404 COUNTRY_NOT_FOUND` |

`:countryCode` is ISO 3166-1 alpha-2, any case. Without `firstVisitedOn` an existing stamp keeps
its date. Deleting the user deletes the stamps; a stamped country cannot be deleted from the
catalog.

**Stamps from finished trips** (`source: 'TRIP'`): every country of a trip the user owns or
travels on (§7.8) whose `endDate` is before today (UTC) is in the passport, unless the user
stamped it by hand (`MANUAL` wins). Its `firstVisitedOn` is the start date of that country's
first finished trip, `tripId` that trip, `stampedAt` the day after it ended. These stamps are
derived when the passport is read (nothing is stored), so they follow the trips: deleting the
trip or its city removes them, and `DELETE /users/me/passport/:countryCode` does not.

```ts
interface Passport {
  stamps: {
    countryCode: string; country: string; flagEmoji: string | null; continent: string | null;
    firstVisitedOn: string | null; source: 'MANUAL' | 'TRIP'; tripId: string | null;
    stampedAt: string;          // ISO 8601 UTC; stamps are oldest first
  }[];
  stats: {
    countries: number;
    totalCountries: number;     // countries and territories in the catalog (250)
    percentOfWorld: number;     // one decimal
    continents: number;
    continentsVisited: string[];
  };
}
```

### 7.6 Day-by-day itinerary (stops and notes)

**Implemented** (migration `20261218120000_itinerary_collaboration`). A day is a number, not a
row: day 1 is `startDate`. `GET /trips/:tripId` returns `TripDetail` = `Trip` + `days[]`, one
entry per date (at most 366) with its stops in order. Every endpoint is 🔐 Bearer,
`Cache-Control: no-store`. Roles: §7.8. Changes lock the trip row, so concurrent edits of one
trip run one after another.

| Method & path | Role | Body | Success | Errors |
|---|---|---|---|---|
| `GET /trips/:tripId` | viewer | — | `200` `TripDetail` | `400`, `404` |
| `POST /trips/:tripId/stops` | editor | `CreateStop` | `201` `TripStop` (appended to its day) | `400`, `403`, `404`, `409` (30 stops per day) |
| `PATCH /trips/:tripId/stops/:stopId` | editor | any `CreateStop` field; `null` clears | `200` `TripStop` | `400`, `403`, `404`, `409` |
| `DELETE /trips/:tripId/stops/:stopId` | editor | — | `204` (photos go too; the day closes the gap) | `403`, `404` |
| `PUT /trips/:tripId/days/:dayNumber/order` | editor | `{ stopIds: string[] }` | `200` `TripDay` | `400`, `403`, `404` |
| `PUT /trips/:tripId/destinations/order` | editor | `{ destinationIds: string[] }` | `200` `Trip` | `400`, `403`, `404` |

```ts
interface CreateStop {
  dayNumber: number;              // 1..number of days of the trip
  name: string;                   // 1-120, trimmed
  note?: string | null;           // ≤ 2000, line breaks allowed; '' → null
  startTime?: string | null;      // 'HH:MM' 24-hour
  address?: string | null;        // ≤ 300
  latitude?: number | null;       // together with longitude, or neither
  longitude?: number | null;
  destinationId?: string | null;  // a TripDestination.id of THIS trip (400 otherwise)
}
interface TripStop extends Required<CreateStop> {
  id: string; position: number;   // 0-based within the day
  photos: StopPhoto[]; createdAt: string; updatedAt: string;
}
interface TripDay { dayNumber: number; date: string; stops: TripStop[] }
interface TripDetail extends Trip { days: TripDay[] }
```

- A new `dayNumber` in `PATCH` moves the stop to the end of that day.
- Reorder lists must contain **every** current id exactly once, otherwise `400` (a stale
  client reloads). New cities are appended at the end of `destinations`.
- `PUT /trips/:tripId` keeps day numbers, so stops move with the start date. Making the trip
  shorter than its last day with stops answers `409 CONFLICT`.
- Removing a city keeps its stops, with `destinationId: null`.
- `Trip` (list and detail) now also carries `role` (`OWNER`\|`EDITOR`\|`VIEWER`) and
  `owner: { displayName }`.

### 7.7 Stop photos

| Method & path | Role | Body | Success | Errors |
|---|---|---|---|---|
| `POST /trips/:tripId/stops/:stopId/photos` | editor | the raw image, `Content-Type: image/jpeg`\|`image/png`\|`image/webp` | `201` `StopPhoto` | `403`, `404`, `409` (6 per stop), `413` (> 3 MB), `415` |
| `GET /trips/:tripId/stops/:stopId/photos/:photoId` | viewer | — | `200` image bytes | `404` |
| `DELETE /trips/:tripId/stops/:stopId/photos/:photoId` | editor | — | `204` | `403`, `404` |

`interface StopPhoto { id: string; contentType: string; byteSize: number; createdAt: string }`.
The type is decided by the file signature, not the header: anything that is not really a
JPEG, PNG or WebP answers `415`. The bytes are stored in PostgreSQL (`bytea`). The image
endpoint needs the Bearer header, so the frontend loads it with `fetch` and shows a blob URL.

### 7.8 Members and invitations

The owner is `trips.user_id`. Others reach a trip only as members:

| Action | Viewer | Editor | Owner |
|---|---|---|---|
| See trip, itinerary, photos, members; download PDF; leave | ✓ | ✓ | ✓ |
| Change name/dates, cities, stops, photos | | ✓ | ✓ |
| Delete trip; invite, remove, change roles; share link | | | ✓ |

No access → `404 RESOURCE_NOT_FOUND` (as if the trip did not exist); access without the role →
`403 FORBIDDEN`.

| Method & path | Role | Body | Success |
|---|---|---|---|
| `GET /trips/:tripId/members` | viewer | — | `200` `TripMembers` (e-mails and pending invitations only for the owner) |
| `POST /trips/:tripId/invitations` | owner | `{ email, role: 'EDITOR'\|'VIEWER' }` | `201` `{ id, email, role, createdAt }`; `409` already owner/member/pending, or 20 people |
| `DELETE /trips/:tripId/invitations/:invitationId` | owner | — | `204` |
| `PATCH /trips/:tripId/members/:userId` | owner | `{ role }` | `204` |
| `DELETE /trips/:tripId/members/:userId` | owner, or the member themselves (leave) | — | `204` |
| `GET /users/me/invitations` | 🔐 | — | `200` `MyInvitation[]` (pending, to my e-mail) |
| `POST /users/me/invitations/:invitationId/accept` · `/decline` | 🔐 | — | `200` `{ tripId }`; `404` if not mine or not pending; acceptance returns `409 CONFLICT` for an existing member, the owner or a full trip |

No e-mail is sent: the invited person sees the invitation after signing in (or registering)
with that address. `GET /trips` lists own **and** shared trips.

The 20 places per trip count members and pending e-mail invitations to non-members.
The owner takes no place. A matching invitation reserves one place, which acceptance
through either channel converts to membership. The separate limit of 20 open invitation
links (section 7.13) does not reserve places. Both channels lock the trip before joining.

Acceptance never changes an existing role. If the owner or a member tries to accept a
pending e-mail invitation, the server revokes that invitation before returning `409`.
Joining by link or removing a member also revokes their pending e-mail invitation.
A conflicting link attempt leaves the shared link available to others. Removing a member
does not block them from using a still-valid, unused link. The owner can revoke the link.

### 7.9 Share link and PDF

| Method & path | Auth / role | Success |
|---|---|---|
| `GET /trips/:tripId/share-link` | owner | `200` `{ active, createdAt }` |
| `POST /trips/:tripId/share-link` | owner | `201` `{ token, createdAt }` — shown **once**; an earlier link stops working |
| `DELETE /trips/:tripId/share-link` | owner | `204` (idempotent) |
| `GET /shared/:token` | 🔓 | `200` `SharedTrip`: name, dates, cover, `owner.displayName`, `destinations`, `days` — no user ids, e-mails or roles |
| `GET /shared/:token/photos/:photoId` | 🔓 | image bytes |
| `GET /shared/:token/pdf` | 🔓 | `application/pdf` |
| `GET /trips/:tripId/pdf` | viewer | `application/pdf`, `Content-Disposition: attachment; filename="<name>-itinerary.pdf"` |

The public page is `/shared/<token>` in the frontend. Only the SHA-256 of the token is stored. A
malformed, unknown or turned-off token answers `404`. `/shared` responses are `no-store` and
rate limited per IP. The PDF (A4, PDFKit, embedded DejaVu Sans subset for Turkish and other
Latin letters) starts with a midnight cover (title, cities, dates; the first city's Unsplash
photo with its credit when `UNSPLASH_ACCESS_KEY` is set and the download succeeds within 4 s),
then the route with a straight-line overview of the located stops coloured by day (not roads,
distances or travel times), then every day with its stops, times, addresses, notes and up to two
JPEG/PNG photos per stop.

### 7.10 Account deletion

`DELETE /users/me` 🔐 with `{ password }` → `204` and the refresh cookie cleared; wrong password
→ `400 VALIDATION_ERROR` (`password`). Rate limited like password changes. Deletes sessions,
favorites, passport, the user's own trips (with everything in them) and their memberships;
photos they added to other people's trips stay without an uploader; pending invitations to
their e-mail are declined.


### 7.11 Place search

`GET /places/search?q=<2-100 chars>&near=<destination id>&limit=<1-10, default 5>` 🔐, rate
limited. Geoapify Geocoding Autocomplete; with `near` results around that city come first;
cached 24 h. `data: { id, name, address, latitude, longitude, type, countryCode }[]`,
`meta: { count, attribution }` (show the OpenStreetMap attribution). `name`, `address`,
`latitude` and `longitude` can be sent unchanged to `POST /trips/:tripId/stops`. Errors: `400`,
`404 DESTINATION_NOT_FOUND` (unknown `near`), `503 SERVICE_NOT_CONFIGURED` (no
`GEOAPIFY_API_KEY`), `502 UPSTREAM_ERROR`.

### 7.12 Route optimization suggestion

`GET /trips/:tripId/route-suggestion` 🔐 viewer. Keeps the first city as the start and orders
the others for the shortest total great-circle distance (open path): every order is tried up
to 9 cities (`method: 'exact'`), above that nearest neighbour + 2-opt (`'heuristic'`). Never
suggests a longer route than the current one. Read-only: apply it with
`PUT /trips/:tripId/destinations/order` and `suggested.order`.

```ts
interface RoutePlan { order: string[] /* TripDestination.id */; distanceKm: number;
                      legs: { from: string; to: string; distanceKm: number }[] }
interface RouteSuggestion { current: RoutePlan; suggested: RoutePlan; savingKm: number;
                            alreadyBest: boolean; method: 'exact' | 'heuristic' }

### 7.13 Invitation links

**Implemented** (migration `20261219140000_trip_sharing`, which adds `trip_invites` and
`trip_members.invite_id` on top of §7.8). A second way to join a trip, next to the e-mail
invitations of §7.8: the owner creates a link for **editor** or **viewer**; whoever opens it and
signs in joins the trip with that role. Members, roles, removing and leaving are the same as in
§7.8. Code: `src/{services,controllers,validators,types}/tripSharing*`, `src/routes/invitation.routes.ts`.

| Method & path | Auth | Body | Success | Errors |
|---|---|---|---|---|
| `POST /trips/:tripId/invite-links` | 🔐 owner | `{ role: 'editor' \| 'viewer', expiresInDays?: 1–30 }` (default 7) | `201` `TripInvitation & { token }`; the token is shown **only here** | `400`, `401`, `403`, `404`, `409 CONFLICT` (20 open links), `429` |
| `GET /trips/:tripId/invite-links` | 🔐 owner | — | `200` `TripInvitation[]`, newest first, never a token | `400`, `401`, `403`, `404` |
| `DELETE /trips/:tripId/invite-links/:invitationId` | 🔐 owner | — | `204`; revoking twice is fine | `400`, `401`, `403`, `404`, `409 CONFLICT` (already accepted) |
| `POST /trips/:tripId/leave` | 🔐 editor/viewer | — | `204`; same as `DELETE /trips/:tripId/members/<me>` | `400`, `401`, `403` (owner), `404` |
| `POST /invitations/preview` | 🔓 | `{ token }` | `200` `InvitationPreview` | `400`, `404 RESOURCE_NOT_FOUND`, `410 INVITATION_EXPIRED`, `410 INVITATION_NOT_PENDING` (used or revoked), `429` |
| `POST /invitations/accept` | 🔐 | `{ token }` | `200` `Trip` (with the new `role`) | `400`, `401`, `404`, `409 CONFLICT` (already on the trip or no seat available; the link stays usable), `410` as above, `429` |

**Security**

- The token is 32 random bytes in base64url (43 characters). Only its SHA-256 hash is stored.
  It travels in the JSON body, never in a URL path, so it stays out of access logs, history and
  `Referer`. Suggested link: `https://<app>/#invite=<token>` (the fragment never reaches a server).
- A link is single-use: accepting locks the trip row and the link, joins the trip and marks it
  accepted in one transaction; of two concurrent accepts exactly one succeeds, the other gets `410`.
- `POST /invitations/preview` and `/accept` share a per-IP limit, `POST …/invite-links` has its
  own: `INVITE_RATE_LIMIT_MAX` per 15 minutes (default 30), in-memory per API process.
- The preview shows the trip's name, dates and cities and the inviter's display name; never an
  e-mail address or an id. Responses never echo a token.

```ts
interface TripInvitation {
  id: string;
  role: 'editor' | 'viewer';
  status: 'pending' | 'accepted' | 'revoked' | 'expired';
  createdAt: string; expiresAt: string;
  acceptedAt: string | null; revokedAt: string | null;
  acceptedBy: { displayName: string } | null;
}

interface InvitationPreview {
  trip: { name: string; startDate: string; endDate: string;
          destinations: { name: string; country: string; countryCode: string }[] };
  role: 'editor' | 'viewer';
  invitedBy: { displayName: string };
  expiresAt: string;
}
```
```

### 7.14 Triply AI (itinerary planner and trip assistant)

**Implemented**, no migration. One model provider, backend only, through its official SDK:
Anthropic Claude (`ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL` default `claude-opus-5-6`,
`ANTHROPIC_EFFORT`) or Google Gemini (`GEMINI_API_KEY`, `GEMINI_MODEL` default
`gemini-3.5-flash-lite`). Anthropic is used when its key is set, otherwise Gemini; `AI_PROVIDER`
forces one (see `.env.example`). The endpoints, bodies and errors below are the same for both.
Code: `src/services/ai/*`, `src/integrations/{anthropic,gemini}/*`,
`src/{controllers,routes,validators}/ai*`.

| Method & path | Auth | Body | Success | Errors |
|---|---|---|---|---|
| `POST /ai/city-suggestions` | 🔐 | `{ countryCode, startDate, endDate, preferences? }` | `200` `CitySuggestions` (nothing saved) | `400`, `401`, `404 COUNTRY_NOT_FOUND`, `429`, AI errors |
| `POST /ai/itineraries` | 🔐 | `{ cities: destinationId[] (1–8), startDate, endDate (≤ 21 days), name?, preferences? }` | `200` `ItineraryPreview` (nothing saved) | `400`, `401`, `404 DESTINATION_NOT_FOUND`, `429`, AI errors |
| `POST /ai/itineraries/:proposalId/apply` | 🔐 the proposal's user | `{ name?, omitStops?: ref[] }` | `201` `Trip` (new trip, owner = caller); repeats return the same trip | `400`, `401`, `410 PROPOSAL_EXPIRED` |
| `POST /trips/:tripId/ai/chat` | 🔐 viewer | `{ messages: { role: 'user' \| 'assistant'; content }[] (1–20, last = user), preferences? }` | `200` `ChatAnswer`; a `proposal` only for owner/editor | `400`, `401`, `404`, `429`, AI errors |
| `POST /trips/:tripId/ai/proposals/:proposalId/apply` | 🔐 editor | `{ confirmRemovals?: boolean }` | `200` `TripDetail`; repeats return the same result | `400`, `401`, `403`, `404`, `409 CONFIRMATION_REQUIRED` (removes stops, not confirmed), `409 PROPOSAL_STALE` (the trip changed since), `410 PROPOSAL_EXPIRED` |

AI errors: `503 SERVICE_NOT_CONFIGURED` (no or rejected key), `503 AI_UNAVAILABLE` (provider down,
rate limited, no verified places), `502 AI_INVALID_OUTPUT` (unusable answer), `422 AI_REFUSED`.

`preferences` (all optional): `{ budget?: 'low' | 'medium' | 'high'; pace?: 'relaxed' | 'balanced' | 'packed';
interests?: ('history' | 'culture' | 'museums' | 'architecture' | 'art' | 'nature' | 'food' | 'shopping' | 'nightlife' | 'entertainment' | 'relaxation')[];
food?: string (≤ 200); notes?: string (≤ 500) }`.

**Rules**

- Grounded: the model picks references (`P…` places from Geoapify/OpenStreetMap, `F…` dishes
  from the local-food catalog, catalog city slugs). Names, addresses and coordinates are copied
  from that data. Unknown references, days outside the trip, stops in the wrong city,
  duplicates and full days are dropped and listed in `skipped`. Distances are great-circle
  (`straightLineKm`), never travel distances; no travel times or opening hours are produced.
- Preview first: generation and chat never write. A proposal is kept server-side for 30
  minutes (in memory: a restart answers `410`); apply sends only its id.
- Apply runs in one transaction with the trip row locked, re-checks the role, and only if the
  trip's `updated_at` is unchanged since the proposal (`409 PROPOSAL_STALE`, the proposal is
  dropped). Concurrent or repeated applies of one proposal run once.
- Limits: `AI_RATE_LIMIT_MAX` model calls per user per 15 minutes (default 30); at most 10
  stops per generated day, 7 added days per chat proposal.

```ts
interface Leg { from: string; to: string; straightLineKm: number }
interface CitySuggestions { country: { code: string; name: string }; totalDays: number;
  suggestions: { city: { slug; name; countryCode; countryName; latitude; longitude; population; isCapital };
                 days: number; reason: string }[];
  legs: Leg[]; notes: string[]; skipped: string[] }
interface DraftStop { ref: string; name: string; category: string /* place category | 'local-food' */;
  description: string | null; address: string | null; latitude: number | null; longitude: number | null;
  startTime: string | null; aiNote: string; attribution: string }
interface ItineraryPreview { proposalId: string; expiresAt: string; skipped: string[];
  placesUnavailable: string[]; aiGenerated: true;
  draft: { name; startDate; endDate; cities: { slug; name; countryCode; countryName; latitude; longitude }[];
           legs: Leg[]; notes: string[];
           days: { dayNumber; date; citySlug; theme; stops: DraftStop[]; straightLineKm: number | null;
                   transfer: Leg | null }[] } }
interface ChatAnswer { reply: string; impractical: string | null; skipped: string[]; readOnly: boolean;
  aiGenerated: true;
  proposal: null | { proposalId; expiresAt; newEndDate: string | null; requiresConfirmation: boolean;
    changes: { kind: 'add' | 'remove' | 'move' | 'time' | 'reorder' | 'add_days'; description: string; dayNumber: number | null }[];
    removals: { id: string; name: string; dayNumber: number }[];
    days: { dayNumber; date; changed: boolean; straightLineKm: number | null;
            stops: { id: string | null; name; startTime; latitude; longitude; isNew: boolean; moved: boolean }[] }[] } }
```

---

## 8. Planned endpoints overview

Detailed request/response schemas will be added to this document when each phase starts.
🔓 = public, 🔐 = signed in. The role column refers to the permission matrix in
[database-architecture.md §7](database-architecture.md#7-authorization-and-privacy).

### 8.1 Health (implemented)

| Method & path | Auth | Purpose |
|---|---|---|
| `GET /health` | 🔓 | API is running |
| `GET /health/db` | 🔓 | Database reachable (`200` / `503`) |

### 8.2 Catalog

| Method & path | Auth | Purpose |
|---|---|---|
| `GET /destinations` | 🔓 | §5.1 |
| `GET /destinations/:slug` | 🔓 | §5.2 |
| `GET /destinations/random` | 🔓 | **Implemented.** One random `Destination` (§6.1). Optional `continent` (§5.1 values), `country` (ISO alpha-2) and `featured` (`true`\|`false`). Registered before `/:slug`; `random` is a reserved slug. `Cache-Control: no-store`. Errors: `400 VALIDATION_ERROR`, `404 DESTINATION_NOT_FOUND` (no match). |
| `GET /destinations/:slug/places` | 🔓 | **Implemented.** §5.4 |
| `GET /destinations/:slug/images` | 🔓 | **Implemented.** Up to 5 Unsplash photos (`search/photos`, `query="<city> <country>"`, landscape, `content_filter=high`). `data[]`: `CityImage` fields (`url` = hotlinked `urls.regular`, `altText`, `attribution` = "Photo by <name> on Unsplash", `license`, `sourceUrl` = photo page) plus `id`, `provider`, `thumbnailUrl`, `width`, `height`, `color`, `blurHash`, `photographer` (`name`, `username`, `profileUrl`). Links carry `utm_source=triply&utm_medium=referral`. Show the photographer credit next to each photo; never download or re-host the files. `meta.unsplash`: `ok`\|`not_configured`\|`unavailable` — always `200` with `[]` when the key is missing or Unsplash fails. Cached 1 h (max 300). |
| `GET /destinations/:slug/time` | 🔓 | **Implemented.** Computed with `Intl` from `cities.timezone`, no external call. `data`: `id`, `timezone`, `localDate`, `localTime` (`HH:mm:ss`), `localDateTime`, `weekday`, `utcOffset` (`+03:00`), `utcOffsetMinutes`, `utcDateTime`. `Cache-Control: no-store`. Errors: `404 DESTINATION_NOT_FOUND`. |
| `GET /currencies/rates` | 🔓 | **Implemented.** Frankfurter v2 (`/v2/rates?base=&quotes=`). Query: `base` (ISO 4217, default `EUR`), `targets` (comma-separated, max 30, default `TRY,EUR,USD` minus the base). `data`: `{ base, date, rates: { "TRY": 55.31, … } }` (rates are numbers, not money amounts); `meta`: `fetchedAt`, `attribution[]`. Cached 1 h (max 200). Errors: `400 VALIDATION_ERROR` (invalid or unsupported currency), `502 UPSTREAM_ERROR`. |
| `GET /destinations/:slug/weather` | 🔓 | **Implemented.** Open-Meteo, city coordinates and timezone, °C and km/h. `data`: `timezone`, `units`, `current` (`time`, `temperature`, `apparentTemperature`, `humidity`, `windSpeed`, `weatherCode`, `condition`, `description`, `isDay`), `daily[7]` (`date`, `weatherCode`, `condition`, `description`, `temperatureMin`, `temperatureMax`, `precipitationProbability` or null). `meta`: `fetchedAt`, `attribution[]` (must be displayed). Cached 15 min (max 500 entries), 3 s timeout. Errors: `404 DESTINATION_NOT_FOUND`, `502 UPSTREAM_ERROR` (hide the widget). |
| `GET /countries` | 🔓 | §5.3 |
| `GET /destinations/:slug/guide` | 🔓 | **Implemented (overview).** English Wikipedia introduction via the MediaWiki Action API (`action=query`, `prop=extracts\|coordinates\|pageprops\|info`, redirects followed). Candidate titles: name, `name (city)`, `name City`, `name, region`, `name, country`, local name. A page is accepted only if it is not missing or a disambiguation page, is not a section redirect, has primary coordinates within 50 km of the city and, when `cities.wikidata_id` is set, the same Wikidata item. Otherwise `cities.description`, then the generated sentence. `data`: `id`, `name`, `country`, `countryCode`, `overview` (`text`, `source`: `wikipedia`\|`curated`\|`generated`, `sourceUrl`, `title`, `wikidataId`, `language`). `meta`: `wikipedia` (`ok`\|`no_match`\|`unavailable`), `attribution[]` (CC BY-SA 4.0 with article link; **must be displayed**). Always `200` for a known slug, even when Wikipedia fails. Cached 24 h (max 500), 3 s timeout, ≤ 3 concurrent Wikimedia requests. Errors: `404 DESTINATION_NOT_FOUND`. |
| `GET /countries/:code` | 🔓 | Country guide: description, currency, destinations, local foods |
| `GET /places/search?q=&lat=&lng=` | 🔓 | Map place search proxied to the external provider (rate-limited) |

### 8.3 Auth and profile

| Method & path | Auth | Purpose |
|---|---|---|
| `POST /auth/register` · `/login` · `/refresh` · `/logout` | 🔓 (cookie, CSRF-checked) | **Implemented.** §7.2 |
| `POST /auth/logout-all` | 🔐 | **Implemented.** §7.2 |
| `GET /users/me` · `PATCH /users/me` · `PATCH /users/me/password` | 🔐 | **Implemented.** §7.2 |
| `DELETE /users/me` | 🔐 | **Implemented.** §7.10 |

### 8.4 Trips and itinerary

> **Implemented with a simpler shape** — see §7.3 and §7.6–§7.9 for the real paths. Days are
> numbers (no `days` table), photos are a raw upload, the PDF is `/trips/:tripId/pdf`, reorder
> mismatches answer `400`. Place search is §7.11, route optimization §7.12. The table below is the
> original plan, kept for reference.

| Method & path | Auth / role | Purpose |
|---|---|---|
| `GET /trips` · `POST /trips` · `GET`/`PUT`/`DELETE /trips/:tripId` · `POST /trips/:tripId/destinations` · `DELETE …/destinations/:destinationId` | 🔐 owner | **Implemented** (owner only, no collaborators yet). §7.3 |
| `GET /trips` | 🔐 | Trips I own or collaborate on (planned: collaborators) |
| `POST /trips` | 🔐 | Create trip |
| `GET /trips/:tripId` | 🔐 member | Trip with cities, days and stops (full itinerary) |
| `PATCH /trips/:tripId` · `DELETE /trips/:tripId` | 🔐 owner | Edit / delete trip |
| `POST /trips/:tripId/cities` · `PATCH`/`DELETE …/cities/:tripCityId` | 🔐 editor | Manage the city route |
| `PUT /trips/:tripId/cities/order` | 🔐 editor | Reorder cities (full ordered ID list) |
| `POST /trips/:tripId/days` · `PATCH`/`DELETE …/days/:dayId` | 🔐 editor | Manage days |
| `POST /trips/:tripId/days/:dayId/stops` | 🔐 editor | Add place or custom stop |
| `PATCH /trips/:tripId/stops/:stopId` · `DELETE …` | 🔐 editor | Edit stop, notes, or move to another day |
| `PUT /trips/:tripId/days/:dayId/stops/order` | 🔐 editor | Reorder stops (full ordered ID list) |
| `POST /trips/:tripId/days/:dayId/optimize` | 🔐 editor | **Suggest** an optimized order (does not save) |
| `POST /trips/:tripId/stops/:stopId/photos` | 🔐 editor | Upload photo (`multipart/form-data`) |
| `DELETE /trips/:tripId/photos/:photoId` | 🔐 editor | Delete photo |
| `GET /trips/:tripId/export.pdf` | 🔐 member | PDF itinerary |

Reorder endpoints receive the **complete** list of IDs in the new order. If the list does
not contain exactly the current children, the API returns `409 CONFLICT` (someone else
changed the day meanwhile) and the client reloads.

### 8.5 Collaboration and sharing

> **Implemented with a simpler shape** — §7.8, §7.9 and §7.13. E-mail invitations are answered
> in the app (`/users/me/invitations/:id/accept`); invitation links carry a token in the request
> body (§7.13); one public share link per trip.

| Method & path | Auth / role | Purpose |
|---|---|---|
| `GET /trips/:tripId/members` | 🔐 member | List members (owner + collaborators) |
| `PATCH /trips/:tripId/members/:userId` · `DELETE …` | 🔐 owner | Change role / remove member |
| `POST /trips/:tripId/leave` | 🔐 editor/viewer | Leave a trip |
| `POST /trips/:tripId/invitations` · `GET …` | 🔐 owner | Invite by e-mail / list invitations |
| `DELETE /trips/:tripId/invitations/:invitationId` | 🔐 owner | Revoke invitation |
| `GET /invitations/:token` | 🔓 | Invitation preview (trip title, inviter name, role) |
| `POST /invitations/:token/accept` · `…/decline` | 🔐 | Respond to invitation |
| `POST /trips/:tripId/share-links` · `GET …` | 🔐 owner | Create / list share links (token shown once) |
| `DELETE /trips/:tripId/share-links/:linkId` | 🔐 owner | Revoke link |
| `GET /shared/:token` | 🔓 | Read-only itinerary (no expenses, no e-mails) |
| `GET /shared/:token/export.pdf` | 🔓 | PDF of the shared itinerary |

### 8.6 Expenses, favorites, passport

| Method & path | Auth / role | Purpose |
|---|---|---|
| `GET /trips/:tripId/expenses` · `POST …` | 🔐 member / editor | List (own private + shared) / create |
| `PATCH`/`DELETE /trips/:tripId/expenses/:expenseId` | 🔐 creator or owner | Edit / delete |
| `GET /trips/:tripId/expenses/summary` | 🔐 member | Totals per currency and category |
| `GET /favorites` · `PUT /favorites/:slug` · `DELETE /favorites/:slug` | 🔐 | **Implemented** (cities). §7.2. Country favorites: the table is ready, no endpoint yet. |
| `GET /users/me/passport` | 🔐 | **Implemented.** §7.5 |
| `PUT /users/me/passport/:countryCode` · `DELETE …` | 🔐 | **Implemented.** §7.5 |

---

## 9. Frontend migration notes

Steps for Person 1 to replace the mock dataset:

1. Replace the local 12-city array with `GET /api/v1/destinations?limit=100`.
   The objects already have the `Destination` shape, and the 12 slugs stay the same.
2. Keep client-side search for instant feedback, or send `q` and `country` to the API.
   Both give the same results because the normalization rules are identical (§4.3).
3. Populate the country filter from `GET /api/v1/countries?hasDestinations=true`.
4. Open detail panels with `GET /api/v1/destinations/:slug`.
5. Branch on `code` in error responses, never on `message`.

**To agree on together before implementation:**

- ~~The exact continent labels used by the mock data~~ Confirmed in Stage 8 (§6.1). Only
  `Antarctica` is still open.
- The country names used for display (proposed: ISO short names in English,
  e.g. `Türkiye`, `United States`).
- A shared list of search test cases (Turkish characters, accents, whitespace) that both
  implementations must pass.
- Punctuation in search. Today hyphens and apostrophes are kept:
  - `saint etienne` does not find `Saint-Étienne`;
  - `xian` does not find `Xi’an`.

  Decide together whether both sides should fold punctuation to spaces.
