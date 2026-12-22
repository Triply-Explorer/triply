# Triply AI: verification gates

Run these before relying on Triply AI. Each gate needs credentials that live only in
`backend/.env` (never in the frontend, never committed). The commands print no keys.

| # | Gate | Needs | Command | Pass when |
|---|---|---|---|---|
| 1 | Real provider smoke test | `ANTHROPIC_API_KEY` or `GEMINI_API_KEY` | `npm run ai:smoke` | `PASS 1.` with `ok = true` (the first line names the provider and model) |
| 2 | Country-only generation | key + catalog DB (`DATABASE_URL`) | `npm run ai:smoke -- --country=TR` | `PASS 2.`: 1+ catalog cities with day counts |
| 3 | Single-city generation | key + catalog DB + `GEOAPIFY_API_KEY` | `npm run ai:smoke -- --single=istanbul` | `PASS 3.`: every day has named, located stops |
| 4 | Multi-city generation | same as 3 | `npm run ai:smoke -- --multi=istanbul,izmir` | `PASS 4.`: days follow the city order, `skipped` is small |
| 5 | Chat modification | same as 3 + a **disposable** test user and trip | `TRIPLY_SMOKE_USER_ID=… TRIPLY_SMOKE_TRIP_ID=… npm run ai:smoke` | `PASS 5.` with proposed changes; nothing is written |
| 6 | PostgreSQL concurrency | `TRIPLY_TEST_DATABASE_URL` (local, disposable) | `npm run db:test:deploy && npm run test:db -- tests/integration/ai.db.test.ts` | all tests pass (one trip per repeated apply; 200 + 409 for concurrent proposals; 409 after a manual edit) |

Notes

- Gates 1–5 make real model calls: billed with Anthropic (default `claude-opus-5-6`, effort
  `medium`); within the free tier's limits with Gemini (default `gemini-3.5-flash-lite`), where
  Google may use the content to improve its products: use test data only.
- Gate 5 prints `PASS 5. … SKIPPED` when the two variables are not set: that means not run.
- Gates 2–4 read the public catalog only; previews are kept in memory and nothing is saved.
- Gate 5 never writes: it returns a proposal. Use a test account, never a real user's trip.
- Then, in a browser (signed in with a test account): generate a plan in the Triply AI
  workspace, save it, ask the assistant for a change, Apply and Discard, check the map and
  download the PDF.
