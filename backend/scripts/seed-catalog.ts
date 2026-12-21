/**
 * Seeds the destination catalog (all countries + the featured cities) and the curated
 * local foods (prisma/seed-data/local-foods.json, applied after the catalog).
 *
 *   npm run db:seed:dry-run                 # plan only, READ ONLY transaction, writes nothing
 *   npm run db:seed -- --apply              # one transaction, idempotent upserts
 *   ... --local-test                        # target TRIPLY_TEST_DATABASE_URL (disposable local DB)
 *
 * Without --local-test the target is DIRECT_URL (session pooler) with TLS verification,
 * as for migrations. Without --apply the script never writes. Connection strings, hosts
 * and credentials are never printed.
 */
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import pg from 'pg';
import { applyCatalogSeed, dryRunCatalogSeed, summarizePlan } from '../src/seed/catalogSeed.js';
import { loadCatalogSeed } from '../src/seed/catalogSeedData.js';
import { applyLocalFoodsSeed, loadLocalFoodsSeed } from '../src/seed/localFoodsSeed.js';
import { describeDatabaseError } from '../src/utils/databaseError.js';
import { TEST_DATABASE_URL_VARIABLE, readLocalTestDatabaseUrl } from '../tests/integration/localTestDatabase.js';

const SEED_DIR = new URL('../prisma/seed-data/', import.meta.url);

const { values } = parseArgs({
  options: { apply: { type: 'boolean', default: false }, 'local-test': { type: 'boolean', default: false } },
});

async function createClient(): Promise<{ client: pg.Client; target: string }> {
  if (values['local-test']) {
    // Never loads .env: only the guarded local test URL is accepted.
    const url = readLocalTestDatabaseUrl();
    if (url === undefined) throw new Error(`${TEST_DATABASE_URL_VARIABLE} is not set.`);
    return { client: new pg.Client({ connectionString: url }), target: 'local test database' };
  }
  const { env } = await import('../src/config/env.js');
  const { buildPoolConfig } = await import('../src/config/database.js');
  if (!env.DIRECT_URL) throw new Error('DIRECT_URL is not set.');
  const { connectionString, ssl } = buildPoolConfig(env.DIRECT_URL, env.DB_SSL_CA_PATH);
  return { client: new pg.Client({ connectionString, ssl }), target: 'DIRECT_URL (session pooler)' };
}

const seed = loadCatalogSeed(
  fileURLToPath(new URL('countries.json', SEED_DIR)),
  fileURLToPath(new URL('cities.json', SEED_DIR)),
);
const foods = loadLocalFoodsSeed(fileURLToPath(new URL('local-foods.json', SEED_DIR)));
console.log(`Seed data valid: ${seed.countries.length} countries, ${seed.cities.length} cities, ${foods.length} local foods.`);

const { client, target } = await createClient();
let exitCode = 0;
try {
  await client.connect();
  const mode = values.apply ? 'APPLY' : 'DRY RUN (no writes)';
  console.log(`Target: ${target} | mode: ${mode}`);
  const plan = values.apply ? (await applyCatalogSeed(client, seed)).plan : await dryRunCatalogSeed(client, seed);
  console.log(summarizePlan(plan));
  if (values.apply) {
    const food = await applyLocalFoodsSeed(client, foods);
    console.log(`Local foods: ${food.inserted} inserted, ${food.updated} updated, ${food.unchanged} unchanged.`);
    console.log(`Local food places: ${food.links.inserted} inserted, ${food.links.updated} updated, ${food.links.unchanged} unchanged.`);
  }
  console.log(values.apply ? 'Committed.' : 'Dry run finished; nothing was written.');
} catch (error) {
  exitCode = 1;
  const message = error instanceof Error && error.name.startsWith('Seed') ? error.message : describeDatabaseError(error);
  console.error(`Seed failed, nothing was committed: ${message}`);
} finally {
  await client.end();
}
process.exit(exitCode);
