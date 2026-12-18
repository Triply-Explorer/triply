# Deploying Triply

The frontend goes to **Vercel**, the API to **Render**, and the database stays on
**Supabase**. Vercel forwards every `/api/...` request to Render, so for the browser the
whole app lives on one address. That keeps the login cookie simple (no cross-site cookie
settings) and means the frontend needs no API address of its own.

```
browser ──> triply.vercel.app ──┬── static files (React build)
                                └── /api/*  ──> triply-api.onrender.com ──> Supabase
```

Everything below uses the free plans.

## 1. Database (Supabase)

The schema has to be up to date before the API starts. From `backend/`, with a `.env`
that points at the Supabase project:

```bash
npx prisma migrate status
npx prisma migrate deploy
npm run db:seed:dry-run
npm run db:seed -- --apply
```

`migrate status` should list only migrations that are not applied yet. The seed only
inserts or updates rows; it never deletes anything.

## 2. API (Render)

1. On [render.com](https://render.com), choose **New → Blueprint** and select the
   repository. Render reads `render.yaml` from the repository root and creates the
   `triply-api` web service.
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
3. When the deploy is green, open `https://triply-api.onrender.com/api/v1/health/db`.
   It should answer `"success": true`.

If the name `triply-api` is taken, Render adds a suffix. Then change the address in
`frontend/vercel.json` to match.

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
