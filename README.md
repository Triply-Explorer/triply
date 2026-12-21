# Triply

Triply is a travel planner built around a 3D globe. You spin the Earth, open a city, read
about it, and turn the places you like into a trip: which cities, in which order, and what
to do on each day. Friends can plan the same trip with you, and the finished plan can be
shared with a link or downloaded as a PDF.

We built it as the final project of SE 3355 Web Programming.

## What you can do

- **Explore** – a 3D Earth (CesiumJS) that turns into a street map when you zoom in. Search
  for any of the cities in the catalog, press _Spin the globe_ for a random one, or click a
  country to see its facts and cities.
- **City pages** – a short Wikipedia guide, photos, places to see, local dishes, and what it
  is like there right now: local time, weather and the exchange rate. A country guide sits
  one click away.
- **My Trips** – your next journey comes first, with a live countdown. Pick dates and cities,
  then plan each day with stops, times, notes and photos; when you add a stop you can search
  for the place, and its address and location fill in. The planner can suggest a shorter
  order for the cities. Each trip opens as its own page, and routes are drawn on the globe
  and on the travel atlas.
- **Travelling together** – invite someone by e-mail or with a single-use invitation link,
  as an editor or a viewer.
- **Sharing** – a read-only public link and a printable PDF.
- **My World** – an open passport: the countries of your finished trips are stamped by
  themselves, and you can stamp others by hand. Then a scratch map, the timeline of your
  journeys and badges.
- **Pit Stop** – a short Road Trip game between trips; good rounds earn badges in My World.
- **Account** – register, log in, saved places, account settings (profile, password, sign out
  everywhere), delete the account.

## How it is built

```
frontend/   React 19 + Vite + Tailwind CSS 4, CesiumJS and MapLibre for the maps
backend/    Node.js 24 + Express 5 + TypeScript, Prisma 7, Zod
database    PostgreSQL on Supabase
```

The frontend only talks to our own REST API under `/api/v1`. The backend reads and writes
PostgreSQL through Prisma and calls the outside services (Wikipedia, Open-Meteo,
Frankfurter, Unsplash, Geoapify) so that API keys never reach the browser.

Some decisions worth knowing:

- Passwords are hashed with Argon2id. Login gives a short-lived JWT and an HttpOnly refresh
  cookie that rotates on every use.
- A trip has an owner and optional members (editor or viewer). Anyone else gets `404`, as
  if the trip did not exist.
- Every change to a trip locks the trip row first (`SELECT … FOR UPDATE`), so two people
  editing at the same time cannot break the order of cities or stops.
- Share links, invitation links and refresh tokens are stored only as SHA-256 hashes. Invitation links carry their token in the URL fragment. The frontend removes it from the address bar and sends it in the request body when previewing or accepting an invitation.
- The database enforces its own rules with foreign keys, `CHECK` constraints and unique
  indexes, not only the API.

More detail:

| Document                                                                       | Contents                                       |
| ------------------------------------------------------------------------------ | ---------------------------------------------- |
| [backend/docs/api-contract.md](backend/docs/api-contract.md)                   | every endpoint, request and response           |
| [backend/docs/erd.md](backend/docs/erd.md)                                     | database diagrams                              |
| [backend/docs/database-architecture.md](backend/docs/database-architecture.md) | design of the schema                           |
| [docs/deployment.md](docs/deployment.md)                                       | putting it online (Vercel + Render + Supabase) |

## Running it locally

You need Node.js 24 and a PostgreSQL database. We use a Supabase project; ask the team
for the connection details.

### Backend

```bash
cd backend
cp .env.example .env     # then fill in DATABASE_URL, DIRECT_URL and JWT_ACCESS_SECRET
npm install
npx prisma migrate deploy
npm run db:seed -- --apply
npm run dev
```

The API runs on <http://localhost:5000>. Check it with
<http://localhost:5000/api/v1/health/db>.

`.env.example` explains every variable. A secret for `JWT_ACCESS_SECRET` can be made with:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
```

`GEOAPIFY_API_KEY` and `UNSPLASH_ACCESS_KEY` are optional. Without them the places and
photos sections stay empty, everything else works.

### Frontend

In a second terminal:

```bash
cd frontend
npm install
npm run dev
```

Open <http://localhost:5173>. Vite forwards `/api` to the backend on port 5000, so there is
nothing to configure.

## Tests

```bash
cd backend
npm run typecheck
npm test            # unit tests, no database needed
```

The integration tests run against a real PostgreSQL database on your own machine. They
refuse to start unless the host is `localhost` and the database name contains `test`, so
they cannot touch the shared Supabase data:

```bash
TRIPLY_TEST_DATABASE_URL=postgresql://user:pass@localhost:5432/triply_test npm run db:test:deploy
TRIPLY_TEST_DATABASE_URL=postgresql://user:pass@localhost:5432/triply_test npm run test:db
```

For the frontend, `npm run typecheck`, `npm run lint` and `npm run build` must pass.

## Project layout

```
backend/
  prisma/           schema, migrations, seed data
  src/
    routes/         URL → controller
    controllers/    read and validate the request (Zod), send the response
    services/       the actual work: SQL, transactions, outside APIs
    integrations/   clients for Wikipedia, Open-Meteo, Geoapify, …
  tests/            unit tests; tests/integration/ for the database tests
frontend/
  src/
    features/       one folder per feature (auth, trips, passport, earth, …)
    pages/          the main experience and the public shared-trip page
    lib/api/        fetch wrapper used by every feature
docs/               deployment guide
```

## Team

|                    |                                                                                                                                                                                                            |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Ayfernaz Baygın    | backend foundation: catalog, outside APIs, authentication, favorites, database setup; invitation links; My Trips atlas, trip pages, My World, Road Trip game, saved places                                 |
| Aycan Kurt         | frontend: React app, 3D globe, explore and destination screens, API integration                                                                                                                            |
| Beril Filibelioğlu | backend: trips, day-by-day planning, collaboration, sharing, PDF, place search, route suggestion, passport stamps from trips; trip planner, account settings and city screens, integration of the branches |

## Data and credits

City and country data come from [GeoNames](https://www.geonames.org/) (CC BY 4.0). Map data
© [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors. Satellite imagery:
EOxCloudless Sentinel-2. Guides from Wikipedia, weather from Open-Meteo, exchange rates
from Frankfurter, photos from Unsplash. The PDF uses the DejaVu Sans font.
