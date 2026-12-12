# TRIPLY — Entity-Relationship Diagrams

These diagrams visualize the schema specified in
[database-architecture.md](database-architecture.md). That document is the source of
truth for exact types, defaults and constraints; the diagrams focus on structure.

## How to read the diagrams

Diagrams use Mermaid's crow's-foot notation. Each end of a line shows how many rows
can be on that side.

| Symbol | Meaning |
|---|---|
| `\|\|` | exactly one |
| `\|o` | zero or one (optional reference, nullable foreign key) |
| `\|{` | one or more |
| `o{` | zero or more |

`PK` = primary key, `FK` = foreign key, `UK` = unique key. Types are abbreviated
(`float8` = `double precision`, `numeric` = `numeric(15,3)`, `char` = fixed-length code).

**18 tables in 6 domains:**

| Domain | Tables |
|---|---|
| Identity & Access | `users`, `refresh_tokens` |
| Destination Catalog | `countries`, `cities`, `city_images`, `places`, `local_foods` |
| Trip Planning | `trips`, `trip_cities`, `trip_days`, `trip_stops`, `stop_photos` |
| Collaboration & Sharing | `trip_members`, `trip_invitations`, `trip_share_links` |
| Expenses | `expenses` |
| Personal Travel Profile | `favorites`, `country_visits` |

---

## 1. High-level overview

Relationships only, no columns. The most important paths are
**country → city → place** (catalog) and **trip → day → stop → photo** (planning).

```mermaid
erDiagram
    users ||--o{ refresh_tokens : "has sessions"
    users ||--o{ trips : "owns"
    users ||--o{ trip_members : "collaborates as"
    users ||--o{ trip_invitations : "sends"
    users ||--o{ expenses : "records"
    users ||--o{ stop_photos : "uploads"
    users ||--o{ favorites : "saves"
    users ||--o{ country_visits : "collects stamps"

    countries ||--o{ cities : "contains"
    countries ||--o{ local_foods : "is known for"
    countries ||--o{ country_visits : "is stamped in"
    countries |o--o{ favorites : "favorited as"
    cities ||--o{ city_images : "has"
    cities |o--o{ places : "contains"
    cities |o--o{ local_foods : "is known for"
    cities |o--o{ favorites : "favorited as"
    places |o--o{ favorites : "favorited as"

    trips ||--o{ trip_cities : "routes through"
    cities ||--o{ trip_cities : "is visited in"
    trips ||--o{ trip_days : "has"
    trip_days ||--o{ trip_stops : "contains"
    places |o--o{ trip_stops : "is planned as"
    trip_stops ||--o{ stop_photos : "has"

    trips ||--o{ trip_members : "has"
    trips ||--o{ trip_invitations : "has"
    trips ||--o{ trip_share_links : "is shared by"

    trips ||--o{ expenses : "has"
    trip_stops |o--o{ expenses : "is linked to"
    trips |o--o{ country_visits : "earns"
```

---

## 2. Identity & Access

```mermaid
erDiagram
    users ||--o{ refresh_tokens : "has"
    refresh_tokens |o--o| refresh_tokens : "replaced by"

    users {
        uuid id PK
        text email UK "stored lowercase"
        text password_hash "Argon2id or bcrypt"
        text display_name
        text avatar_path "storage object path, nullable"
        timestamptz created_at
        timestamptz updated_at
    }

    refresh_tokens {
        uuid id PK
        uuid user_id FK
        text token_hash UK "SHA-256, never the raw token"
        timestamptz expires_at
        timestamptz revoked_at "nullable"
        uuid replaced_by_id FK "rotation chain, nullable"
        timestamptz created_at
    }
```

---

## 3. Destination Catalog

`cities.slug` is exposed to the frontend as `Destination.id`.
`countries` and `cities` match the implemented Prisma models (Stage 7). Columns deferred
from them (`countries.continent`, `currency_code`, `description`; `cities.population`,
`is_featured`) are added by later migrations (database-architecture §4.2).
`local_foods (city_id, country_code)` references `cities (id, country_code)`, so a food's
city must belong to the food's country.

```mermaid
erDiagram
    countries ||--o{ cities : "contains"
    cities ||--o{ city_images : "has"
    cities |o--o{ places : "contains"
    countries ||--o{ local_foods : "is known for"
    cities |o--o{ local_foods : "is known for"

    countries {
        char code PK "ISO 3166-1 alpha-2, e.g. TR"
        char iso3 UK "nullable"
        text name UK
        text search_name "normalized for search"
        timestamptz created_at
        timestamptz updated_at
    }

    cities {
        uuid id PK
        text slug UK "public id, e.g. izmir"
        char country_code FK
        text name
        text local_name "nullable"
        text admin_region "nullable"
        text search_name "normalized for search"
        continent continent "continent of the city"
        float8 latitude
        float8 longitude
        text timezone "IANA, e.g. Europe/Istanbul"
        text description "nullable"
        integer geonames_id UK "nullable"
        text wikidata_id UK "nullable"
        timestamptz created_at
        timestamptz updated_at
    }

    city_images {
        uuid id PK
        uuid city_id FK
        text url
        text alt_text
        text attribution "nullable"
        text license "nullable"
        text source_url "nullable"
        smallint position "unique per city"
        timestamptz created_at
    }

    places {
        uuid id PK
        uuid city_id FK "nullable"
        text name
        place_category category
        text description "nullable"
        text address "nullable"
        float8 latitude
        float8 longitude
        data_source source "TRIPLY or external provider"
        text external_id "unique per source, nullable"
        timestamptz fetched_at "nullable"
        timestamptz created_at
        timestamptz updated_at
    }

    local_foods {
        uuid id PK
        char country_code FK
        uuid city_id FK "nullable, same country"
        text name "unique per country"
        text description
        text image_url "nullable"
        text image_attribution "nullable"
        timestamptz created_at
        timestamptz updated_at
    }
```

---

## 4. Trip Planning

Stops belong to **days**, not to cities, so one day can span several cities.
`trip_stops (day_id, trip_id)` references `trip_days (id, trip_id)`, which makes it
impossible to put a stop on another trip's day.

```mermaid
erDiagram
    users ||--o{ trips : "owns"
    trips ||--o{ trip_cities : "routes through"
    cities ||--o{ trip_cities : "is visited in"
    trips ||--o{ trip_days : "has"
    trip_days ||--o{ trip_stops : "contains"
    places |o--o{ trip_stops : "is planned as"
    trip_stops ||--o{ stop_photos : "has"
    users ||--o{ stop_photos : "uploads"

    trips {
        uuid id PK
        uuid owner_id FK "single owner"
        text title
        text description "nullable"
        date start_date "nullable, paired with end_date"
        date end_date "nullable"
        char default_currency "nullable"
        timestamptz created_at
        timestamptz updated_at
    }

    trip_cities {
        uuid id PK
        uuid trip_id FK
        uuid city_id FK "same city may repeat"
        smallint position "unique per trip"
        date arrival_date "nullable"
        date departure_date "nullable"
        timestamptz created_at
    }

    trip_days {
        uuid id PK
        uuid trip_id FK
        smallint day_number "unique per trip, date is derived"
        text title "nullable"
    }

    trip_stops {
        uuid id PK
        uuid trip_id FK "composite FK with day_id"
        uuid day_id FK
        smallint position "unique per day"
        uuid place_id FK "nullable for custom stops"
        text title
        float8 latitude "custom stops only"
        float8 longitude "custom stops only"
        text address "custom stops only"
        time start_time "local wall-clock time"
        integer duration_minutes "nullable"
        text notes "nullable"
        uuid created_by FK "nullable"
        timestamptz created_at
        timestamptz updated_at
    }

    stop_photos {
        uuid id PK
        uuid stop_id FK
        uuid uploaded_by FK
        text storage_path UK "private bucket path"
        text content_type
        integer size_bytes
        text caption "nullable"
        timestamptz created_at
    }

    users {
        uuid id PK
    }

    cities {
        uuid id PK
    }

    places {
        uuid id PK
    }
```

---

## 5. Collaboration & Sharing

The owner is `trips.owner_id`; `trip_members` lists only editors and viewers.

```mermaid
erDiagram
    trips ||--o{ trip_members : "has"
    users ||--o{ trip_members : "is member"
    trips ||--o{ trip_invitations : "has"
    users ||--o{ trip_invitations : "sends"
    users |o--o{ trip_invitations : "accepts"
    trips ||--o{ trip_share_links : "is shared by"
    users |o--o{ trip_share_links : "creates"

    trip_members {
        uuid trip_id PK, FK
        uuid user_id PK, FK
        trip_member_role role "EDITOR or VIEWER"
        timestamptz joined_at
    }

    trip_invitations {
        uuid id PK
        uuid trip_id FK
        text email "one PENDING per trip and email"
        trip_member_role role
        text token_hash UK
        invitation_status status
        uuid invited_by FK
        uuid accepted_by FK "nullable"
        timestamptz expires_at
        timestamptz responded_at "nullable"
        timestamptz created_at
    }

    trip_share_links {
        uuid id PK
        uuid trip_id FK
        text token_hash UK
        uuid created_by FK "nullable"
        timestamptz expires_at "nullable"
        timestamptz revoked_at "nullable"
        timestamptz created_at
    }

    trips {
        uuid id PK
        uuid owner_id FK
    }

    users {
        uuid id PK
    }
```

---

## 6. Expenses

`expenses (stop_id, trip_id)` references `trip_stops (id, trip_id)`: an expense can only
be linked to a stop of the **same** trip. Amounts are exact decimals, never floats.

```mermaid
erDiagram
    trips ||--o{ expenses : "has"
    trip_stops |o--o{ expenses : "is linked to"
    users ||--o{ expenses : "records"

    expenses {
        uuid id PK
        uuid trip_id FK
        uuid stop_id FK "nullable, same trip only"
        uuid created_by FK
        expense_category category
        text description
        numeric amount "numeric 15,3 and greater than 0"
        char currency "ISO 4217"
        date spent_on "nullable"
        boolean is_private "visible to creator only"
        timestamptz created_at
        timestamptz updated_at
    }

    trips {
        uuid id PK
    }

    trip_stops {
        uuid id PK
        uuid trip_id FK
    }

    users {
        uuid id PK
    }
```

---

## 7. Personal Travel Profile

A favorite points to **exactly one** of country, city or place (CHECK constraint).
`country_visits` has a composite primary key, so each user has at most one stamp per country.

```mermaid
erDiagram
    users ||--o{ favorites : "saves"
    countries |o--o{ favorites : "favorited as"
    cities |o--o{ favorites : "favorited as"
    places |o--o{ favorites : "favorited as"
    users ||--o{ country_visits : "collects"
    countries ||--o{ country_visits : "is stamped in"
    trips |o--o{ country_visits : "earns"

    favorites {
        uuid id PK
        uuid user_id FK
        char country_code FK "nullable, exactly one target"
        uuid city_id FK "nullable"
        uuid place_id FK "nullable"
        timestamptz created_at
    }

    country_visits {
        uuid user_id PK, FK
        char country_code PK, FK
        date first_visited_on "nullable, printed on stamp"
        visit_source source "MANUAL or TRIP"
        uuid trip_id FK "nullable"
        timestamptz created_at
    }

    users {
        uuid id PK
    }

    countries {
        char code PK
    }

    cities {
        uuid id PK
    }

    places {
        uuid id PK
    }

    trips {
        uuid id PK
    }
```

---

## 8. Cardinality summary

| Parent | Child | Cardinality | On parent delete |
|---|---|---|---|
| `users` | `refresh_tokens` | 1 : 0..N | CASCADE |
| `users` | `trips` (owner) | 1 : 0..N | CASCADE |
| `users` ↔ `trips` | via `trip_members` | M : N | CASCADE (both sides) |
| `countries` | `cities` | 1 : 0..N | RESTRICT |
| `cities` | `places` | 0..1 : 0..N | RESTRICT |
| `cities` | `city_images` | 1 : 0..N | CASCADE |
| `countries` | `local_foods` | 1 : 0..N | CASCADE |
| `trips` | `trip_cities` | 1 : 0..N | CASCADE |
| `cities` | `trip_cities` | 1 : 0..N | RESTRICT |
| `trips` | `trip_days` | 1 : 0..N | CASCADE |
| `trip_days` | `trip_stops` | 1 : 0..N | CASCADE |
| `places` | `trip_stops` | 0..1 : 0..N | RESTRICT |
| `trip_stops` | `stop_photos` | 1 : 0..N | CASCADE |
| `trips` | `expenses` | 1 : 0..N | CASCADE |
| `trip_stops` | `expenses` | 0..1 : 0..N | SET NULL (`stop_id` only) |
| `trips` | `trip_invitations` | 1 : 0..N | CASCADE |
| `trips` | `trip_share_links` | 1 : 0..N | CASCADE |
| `users` | `favorites` | 1 : 0..N | CASCADE |
| `users` ↔ `countries` | via `country_visits` | M : N | CASCADE / RESTRICT |
