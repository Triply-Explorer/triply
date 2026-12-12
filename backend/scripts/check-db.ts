/**
 * Read-only connectivity check against the configured database.
 * Runs only `SELECT 1` and prints no hostnames, usernames or connection strings.
 *
 *   npm run db:check
 */
import pg from 'pg';
import { buildPoolConfig, disconnectDatabase } from '../src/config/database.js';
import { env } from '../src/config/env.js';
import { isDatabaseHealthy } from '../src/services/database.service.js';
import { describeDatabaseError } from '../src/utils/databaseError.js';

async function checkRuntimeConnection(): Promise<boolean> {
  const started = performance.now();
  const healthy = await isDatabaseHealthy();
  const ms = Math.round(performance.now() - started);
  console.log(`DATABASE_URL (Prisma Client, transaction pooler): ${healthy ? 'OK' : 'FAILED'} (${ms} ms)`);
  return healthy;
}

async function checkDirectConnection(): Promise<boolean> {
  if (!env.DIRECT_URL) {
    console.log('DIRECT_URL (Prisma CLI, session pooler): not set, skipped');
    return true;
  }

  const pool = new pg.Pool({ ...buildPoolConfig(env.DIRECT_URL, env.DB_SSL_CA_PATH), max: 1 });
  const started = performance.now();
  try {
    await pool.query('SELECT 1');
    const ms = Math.round(performance.now() - started);
    console.log(`DIRECT_URL (Prisma CLI, session pooler): OK (${ms} ms)`);
    return true;
  } catch (error) {
    console.log(`DIRECT_URL (Prisma CLI, session pooler): FAILED - ${describeDatabaseError(error)}`);
    return false;
  } finally {
    await pool.end();
  }
}

const runtimeOk = await checkRuntimeConnection();
const directOk = await checkDirectConnection();
await disconnectDatabase();

process.exit(runtimeOk && directOk ? 0 : 1);
