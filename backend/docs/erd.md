# TRIPLY — Entity-Relationship Diagrams

These diagrams show the database **as it is implemented** (`prisma/schema.prisma` and the
migrations in `prisma/migrations/`). Exact types, defaults and CHECK constraints are in the
migrations; [database-architecture.md](database-architecture.md) explains the design and the
original plan.

## How to read the diagrams

Mermaid crow's-foot notation: each end of a line shows how many rows can be on that side.

| Symbol | Meaning |
|---|---|
| `\|\|` | exactly one |
| `\|o` | zero or one (nullable foreign key) |
| `o{` | zero or more |

`PK` = primary key, `FK` = foreign key, `UK` = unique key.

**14 tables in 4 groups:**

| Group | Tables |
|---|---|
| Identity | `users`, `refresh_tokens` |
| Catalog | `countries`, `cities`, `local_foods` |
| Trip planning and sharing | `trips`, `trip_destinations`, `trip_stops`, `trip_stop_photos`, `trip_members`, `trip_invitations`, `trip_share_links` |
| Personal | `favorites`, `country_visits` |

---

## 1. Overview

Relationships only. The two main paths are **country → city** (catalog) and
**trip → stop → photo** (planning). A stop belongs to a day of the trip by its
`day_number`; there is no separate days table.

```mermaid
erDiagram
    users ||--o{ refresh_tokens : "has sessions"
    users ||--o{ trips : "owns"
    users ||--o{ trip_members : "is member of"
    users ||--o{ trip_invitations : "sends"
    users |o--o{ trip_stop_photos : "uploads"
    users ||--o{ favorites : "saves"
    users ||--o{ country_visits : "collects stamps"
    countries |o--o{ users : "is home of"

    countries ||--o{ cities : "contains"
    countries ||--o{ local_foods : "is known for"
    cities |o--o{ local_foods : "is known for"
    countries ||--o{ country_visits : "is stamped in"
    cities |o--o{ favorites : "saved as"
    countries |o--o{ favorites : "saved as"

    trips ||--o{ trip_destinations : "routes through"
    cities ||--o{ trip_destinations : "is visited in"
    trips ||--o{ trip_stops : "has"
    trip_destinations |o--o{ trip_stops : "is the city of"
    trip_stops ||--o{ trip_stop_photos : "has"
    trips ||--o{ trip_members : "has"
    trips ||--o{ trip_invitations : "has"
    trips ||--o{ trip_share_links : "is shared by"
    trips |o--o{ country_visits : "earns"
```

---

## 2. Identity

Passwords are Argon2id hashes. Refresh tokens are stored as SHA-256 hashes and rotate on
every use; `family_id` lets the server revoke a whole chain when an old token is reused.

```mermaid
erDiagram
    users ||--o{ refresh_tokens : "has"
    refresh_tokens |o--o| refresh_tokens : "replaced by"

    users {
        uuid id PK
        text email UK "lower case"
        text password_hash "Argon2id"
        text display_name
        text avatar_url "nullable"
        text bio "nullable"
        char home_country_code FK "nullable"
        char preferred_currency "nullable"
        int token_version "bumped to sign out everywhere"
        timestamptz password_changed_at "nullable"
        timestamptz created_at
        timestamptz updated_at
    }

    refresh_tokens {
        uuid id PK
        uuid user_id FK
        uuid family_id
        text token_hash UK "SHA-256"
        timestamptz expires_at
        timestamptz revoked_at "nullable"
        uuid replaced_by_id FK "nullable"
        timestamptz created_at
    }
```

---

## 3. Catalog

`cities.slug` is the public id of a destination (`/destinations/istanbul`). A local food
belongs to a country, and optionally to one of its cities.

```mermaid
erDiagram
    countries ||--o{ cities : "contains"
    countries ||--o{ local_foods : "has"
    cities |o--o{ local_foods : "has"

    countries {
        char code PK "ISO 3166-1 alpha-2"
        char iso3 UK "nullable"
        text name UK
        text search_name
        continent continent "nullable"
        text capital "nullable"
        char currency_code "nullable"
        text currency_name "nullable"
        text_array languages
    }

    cities {
        uuid id PK
        text slug UK "public id"
        char country_code FK
        text name
        text local_name "nullable"
        text admin_region "nullable"
        text search_name
        continent continent
        float8 latitude
        float8 longitude
        text timezone "IANA"
        int population "nullable"
        bool is_capital
        bool is_featured
    }

    local_foods {
        uuid id PK
        char country_code FK
        uuid city_id FK "nullable"
        text name "UK with country_code"
        text description
        text source_url "https, nullable"
        text image_url "https, nullable"
    }
```

---

## 4. Trip planning and sharing

The owner is `trips.user_id`; other people reach a trip only through `trip_members`
(role `EDITOR` or `VIEWER`). Deleting a trip deletes everything below it (`ON DELETE CASCADE`).
Removing a city from a trip keeps its stops, with `trip_destination_id` set to null.

```mermaid
erDiagram
    trips ||--o{ trip_destinations : "routes through"
    trips ||--o{ trip_stops : "has"
    trip_destinations |o--o{ trip_stops : "is the city of"
    trip_stops ||--o{ trip_stop_photos : "has"
    trips ||--o{ trip_members : "has"
    trips ||--o{ trip_invitations : "has"
    trips ||--o{ trip_share_links : "has"

    trips {
        uuid id PK
        uuid user_id FK "owner"
        text name "1-120 chars"
        date start_date
        date end_date "on or after start_date"
        text cover_image_url "https, nullable"
        timestamptz created_at
        timestamptz updated_at
    }

    trip_destinations {
        uuid id PK
        uuid trip_id FK
        uuid city_id FK "UK with trip_id"
        int position "order of the route"
        timestamptz created_at
    }

    trip_stops {
        uuid id PK
        uuid trip_id FK
        uuid trip_destination_id FK "nullable"
        int day_number "1 = start date"
        int position "order within the day"
        text name "1-120 chars"
        text note "nullable, max 2000"
        text start_time "HH:MM, nullable"
        text address "nullable"
        float8 latitude "nullable"
        float8 longitude "nullable"
    }

    trip_stop_photos {
        uuid id PK
        uuid stop_id FK
        uuid trip_id FK
        uuid uploaded_by FK "nullable"
        text content_type "jpeg, png or webp"
        int byte_size "max 3 MB"
        bytea data
    }

    trip_members {
        uuid trip_id PK
        uuid user_id PK
        trip_role role "EDITOR or VIEWER"
        timestamptz created_at
    }

    trip_invitations {
        uuid id PK
        uuid trip_id FK
        text email "lower case"
        trip_role role
        uuid invited_by FK
        invitation_status status "PENDING, ACCEPTED, DECLINED, REVOKED"
        timestamptz responded_at "null while PENDING"
    }

    trip_share_links {
        uuid id PK
        uuid trip_id FK
        text token_hash UK "SHA-256"
        timestamptz created_at
        timestamptz revoked_at "null while active"
    }
```

Rules enforced by the database, not only by the API:

- one city at most once per trip: `UNIQUE (trip_id, city_id)`
- one pending invitation per e-mail and trip: partial unique index `WHERE status = 'PENDING'`
- one active share link per trip: partial unique index `WHERE revoked_at IS NULL`
- photo size equals the stored bytes: `CHECK (byte_size = octet_length(data))`

---

## 5. Personal

```mermaid
erDiagram
    users ||--o{ favorites : "saves"
    cities |o--o{ favorites : "saved as"
    countries |o--o{ favorites : "saved as"
    users ||--o{ country_visits : "has"
    countries ||--o{ country_visits : "is stamped in"
    trips |o--o{ country_visits : "earns"

    favorites {
        uuid id PK
        uuid user_id FK
        uuid city_id FK "nullable, UK with user_id"
        char country_code FK "nullable, UK with user_id"
        timestamptz created_at
    }

    country_visits {
        uuid user_id PK
        char country_code PK
        date first_visited_on "nullable, not in the future"
        visit_source source "MANUAL or TRIP"
        uuid trip_id FK "nullable"
        timestamptz created_at
    }
```

---

## 6. What happens on delete

| Deleted row | Effect |
|---|---|
| user | their sessions, favorites, stamps, own trips (with everything in them) and memberships are deleted; photos they added to other trips stay without an uploader |
| trip | cities, stops, photos, members, invitations and share links are deleted; stamps keep the country but lose the trip link |
| trip city | its stops stay, without a city |
| stop | its photos are deleted |
| city or country | refused while a trip or a stamp uses it (`ON DELETE RESTRICT`) |
