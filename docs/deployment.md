# Deploying Triply

The intended deployment uses **Vercel** for the frontend, **Render** for the API and
**Supabase** for PostgreSQL. The Vercel rewrite forwards `/api/...` to Render, so for the browser the
whole app lives on one address. That keeps the login cookie simple (no cross-site cookie
settings) and means the frontend needs no API address of its own.

```
browser ──> triply.vercel.app ──┬── static files (React build)
                                └── /api/*  ──> triply-api.onrender.com ──> Supabase
```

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
3. Verify the actual service URL against the API rewrite in `frontend/vercel.json`.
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

`vercel.json` also sends every other path to `index.html`, so links like
`/shared/<token>` work when opened directly.

## 4. Check

- the home page loads and the globe turns
- searching for a city returns results
- register, log out, log in again (this tests the cookie through the proxy)
- create a trip, add a stop, download the PDF
- create a share link and open it in a private window

## Preview deployments

Vercel also builds every branch on its own address. Those addresses are not in
`CLIENT_URL`, so logging in fails there. Add them to `CLIENT_URL` (comma separated) if
you need them.
