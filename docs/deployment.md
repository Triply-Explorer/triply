# Deploying Triply

The intended deployment uses **Vercel** for the frontend, **Render** for the API and
**Supabase** for PostgreSQL. The Vercel rewrite forwards `/api/...` to Render, so for the browser the
whole app lives on one address. That keeps the login cookie simple (no cross-site cookie
settings) and means the frontend needs no API address of its own.

```
browser ──> triply.vercel.app ──┬── static files (React build)
                                └── /api/*  ──> triply-api.onrender.com ──> Supabase

browser ──> Preview address ────┬── static files (that branch's build)
                                └── /api/*  ──> staging API ──> staging Supabase (test data only)
```

Only the production host reaches the production API. Every other host, including all
Vercel Preview addresses, is sent to a separate staging API (see
[Preview deployments](#preview-deployments)).

The addresses above are examples. Verify them against the target environment.

## 1. Database (Supabase)

For an existing database, compare the applied migration history, checksums and schema
with the release before starting the API. If they match, skip migrations and seeding.
Stop on unexpected differences and investigate before deploying.

For a new database or an approved schema upgrade, plan migrations separately from
the application rollout. Review the target, backup and recovery plan first.

Catalog seeding is optional. The dry run covers countries and cities only. Applying
the seed can overwrite edited catalog data. Countries and cities commit together,
then local foods and their city links commit separately. A failure in the second
transaction leaves the first committed.

## 2. API (Render)

For an existing service, verify its branch, auto-deploy setting and any pre-deploy
command before merging. The repository Blueprint uses `backend` as its root, builds
with `npm ci --include=dev && npm run build` and starts with `npm start`. These scripts
generate the Prisma client without applying migrations or seeding the database.

1. For a new service, choose **New > Blueprint** on Render and select the repository.
   Review the proposed `triply-api` service in `render.yaml` before creating it.
2. Fill in the values it asks for:

   | Variable | Value |
   |---|---|
   | `DATABASE_URL` | Supabase transaction pooler URL (port 6543) |
   | `DIRECT_URL` | Supabase session pooler URL (port 5432) |
   | `JWT_ACCESS_SECRET` | a new random value: `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"` |
   | `CLIENT_URL` | the Vercel address from step 3, e.g. `https://triply.vercel.app` |
   | `GEOAPIFY_API_KEY`, `UNSPLASH_ACCESS_KEY` | optional; without them places, place search and photos are empty |
   | `EXTERNAL_API_CONTACT` | the repository URL or a team e-mail (Wikipedia asks for it) |

   Use the two pooler URLs, not the "direct connection" one: the pooler works over IPv4,
   which every host supports.
3. Verify the actual service URL against the production API rewrite in
   `frontend/vercel.json` (the rule with the `host` condition).
   The Blueprint checks `/api/v1/health`, which can succeed while the database is offline.
   After an approved deployment, also check `/api/v1/health/db` on that service for
   HTTP 200 and `"success": true`.

A free Render service sleeps after 15 minutes without traffic. The first request after
that takes up to a minute; open the site a few minutes before a demo.

## 3. Frontend (Vercel)

1. On [vercel.com](https://vercel.com), **Add New → Project**, pick the repository and set
   **Root Directory** to `frontend`. Vercel detects Vite; the defaults are right
   (`npm run build`, output `dist`).
2. Do not set `VITE_API_BASE_URL`: the default `/api/v1` goes through the rewrite in
   `frontend/vercel.json`.
3. Deploy, then put the address Vercel gives you into `CLIENT_URL` on Render and redeploy
   the API.

`vercel.json` has two `/api` rules, applied in order (the first match wins):

1. requests whose host is exactly `triply.vercel.app` go to the production API;
2. every other host goes to the staging API.

A new production domain (for example a custom domain) therefore reaches **staging** until a
rule with its exact host is added above the staging rule, and its origin is added to the
production `CLIENT_URL`. That fails safe: an address that is not listed never reaches
production data. The `host` condition uses `{ "eq": "..." }` because a plain string is read
as a regular expression.

`vercel.json` also sends every other path to `index.html`, so links like
`/shared/<token>` work when opened directly.

## 4. Check

- the home page loads and the globe turns
- searching for a city returns results
- register, log out, log in again (this tests the cookie through the proxy)
- create a trip, add a stop, download the PDF
- create a share link and open it in a private window

## Preview deployments

Vercel builds every branch on its own address, such as
`triply-<hash>-<team>.vercel.app` or `triply-git-<branch>-<team>.vercel.app`. Previews run
code that has not been reviewed yet, so they never talk to the production API, its database
or its users. Do **not** add Preview addresses to the production `CLIENT_URL`.

Instead, `frontend/vercel.json` sends their `/api` requests to a staging API with its own
database. The staging API trusts the Preview addresses through `CLIENT_ORIGIN_PATTERN`,
so new branches need no configuration.

### Staging setup (once)

1. **Database:** create a separate Supabase project (for example `triply-staging`). Never
   copy production users or data into it. Apply the migrations and, optionally, seed the
   catalog, with `DIRECT_URL` pointing at the **staging** project only:

   ```
   npx prisma migrate deploy
   npm run db:seed -- --apply
   ```

   Both commands use `DIRECT_URL`. Check it before running them.
2. **API:** create a second Render web service (for example `triply-api-staging`) from the
   same repository, with the same settings as `triply-api` (root `backend`, the same build
   and start commands, health check `/api/v1/health`). Set:

   | Variable | Value |
   |---|---|
   | `NODE_ENV` | `production` |
   | `NODE_VERSION` | `24` |
   | `APP_ENV` | `staging` |
   | `TRUST_PROXY` | `2` |
   | `DB_SSL_CA_PATH` | `certs/supabase-ca-2021.crt` |
   | `DATABASE_URL`, `DIRECT_URL` | the **staging** Supabase pooler URLs |
   | `JWT_ACCESS_SECRET` | a **new** random value, never the production one |
   | `CLIENT_URL` | at least one exact origin, e.g. the Preview address of a staging branch |
   | `CLIENT_ORIGIN_PATTERN` | see below |
   | `GEOAPIFY_API_KEY`, `UNSPLASH_ACCESS_KEY` | optional; separate keys keep quotas apart |
   | `ANTHROPIC_API_KEY`, `GEMINI_API_KEY` | leave unset (AI answers 503), or separate keys with spending limits |

   Never give the staging service production database URLs, the production JWT secret or
   other production credentials.
3. **Pattern:** for a Vercel team slug `<team>`, use

   ```
   ^https://triply-(?:[a-z0-9]{9}|git-[a-z0-9-]{1,63})-<team>\.vercel\.app$
   ```

   The server refuses to start if the pattern is set without `APP_ENV=staging`, is not
   anchored (`^https://` ... `$`), is not a valid regular expression, or matches obviously
   foreign origins (any Vercel project, another team, plain http, other domains). The
   pattern only admits origins on staging; production accepts nothing but its exact
   `CLIENT_URL`.
4. **Routing:** replace the placeholder `https://triply-api-staging.invalid` in
   `frontend/vercel.json` with the staging service's address. Until then Preview API calls
   fail, and production is unaffected.
5. **Protection:** keep Vercel Deployment Protection (Vercel Authentication) on for
   Previews, so only team members can open them.

### Check

On a Preview:

- `/api/v1/health/db` answers HTTP 200 (served by staging);
- register a **new** test account, log out and log in again (production accounts do not
  exist on staging);
- the `triply_refresh` cookie is set for the Preview host only.

On production (`triply.vercel.app`), after the change is deployed: log in with an existing
account. If that fails, production requests are reaching staging: check the `host` rule in
`vercel.json` first.

### Why not a pattern on production

A pattern on `*.vercel.app` names cannot prove that an address belongs to this project:
another account can choose project and team names that produce a matching host. On
staging that risk is limited to test accounts. On production it would expose real users,
and it would also put unreviewed branch code in front of their sessions.
