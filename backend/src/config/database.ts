import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PrismaPg } from '@prisma/adapter-pg';
import type { PoolConfig } from 'pg';
import { PrismaClient } from '../generated/prisma/client.js';
import { describeDatabaseError } from '../utils/databaseError.js';
import { env, isProduction } from './env.js';

/**
 * SSL query parameters in the URL would override the `ssl` object below
 * (node-postgres merges URL options last), so they are removed and TLS is
 * configured explicitly: always encrypted, always certificate-verified.
 */
const SSL_URL_PARAMS = [
  'ssl',
  'sslmode',
  'sslcert',
  'sslkey',
  'sslrootcert',
  'sslaccept',
  'sslnegotiation',
  'uselibpqcompat',
];

/**
 * The backend/ directory. This file sits at the same depth in src/ (tsx) and
 * dist/ (compiled), so `../..` points there in both cases.
 */
const BACKEND_ROOT = fileURLToPath(new URL('../..', import.meta.url));

/**
 * Relative CA paths (e.g. `certs/supabase-ca-2021.crt`) are resolved against
 * backend/, not the working directory, so the same value works on Windows and
 * Linux wherever the process is started from. Absolute paths are kept as-is.
 */
export function resolveCaPath(caPath: string): string {
  return resolve(BACKEND_ROOT, caPath);
}

export function buildPoolConfig(connectionString: string, caPath?: string): PoolConfig {
  const url = new URL(connectionString);
  for (const param of SSL_URL_PARAMS) {
    url.searchParams.delete(param);
  }

  return {
    connectionString: url.toString(),
    // Kept low: Supabase Free pooler limits are shared by every instance and dev reload.
    max: env.DB_POOL_MAX,
    // An idle period longer than idleTimeoutMillis empties the pool, so the next request opens a
    // fresh connection; the connection timeout must cover that handshake (DB_* in env.ts).
    connectionTimeoutMillis: env.DB_CONNECTION_TIMEOUT_MS,
    idleTimeoutMillis: env.DB_IDLE_TIMEOUT_MS,
    query_timeout: env.DB_QUERY_TIMEOUT_MS,
    keepAlive: env.DB_KEEPALIVE,
    keepAliveInitialDelayMillis: env.DB_KEEPALIVE_INITIAL_DELAY_MS,
    ssl: {
      rejectUnauthorized: true,
      ...(caPath ? { ca: readFileSync(resolveCaPath(caPath), 'utf8') } : {}),
    },
  };
}

/**
 * Defaults for every interactive transaction ($transaction(async (tx) => …)); a call that passes
 * only isolationLevel keeps these. Prisma's own defaults (maxWait 2 s, timeout 5 s) are shorter
 * than the pool's connection timeout (DB_CONNECTION_TIMEOUT_MS, 15 s): on a slow link a
 * transaction that needed a new connection failed with P2028 while plain queries still waited
 * for theirs. maxWait covers getting a connection and BEGIN; timeout caps the whole transaction
 * (each of its queries is also limited by query_timeout).
 */
export const TRANSACTION_OPTIONS = { maxWait: 15_000, timeout: 10_000 } as const;

function createPrismaClient(): PrismaClient {
  const adapter = new PrismaPg(buildPoolConfig(env.DATABASE_URL, env.DB_SSL_CA_PATH), {
    onPoolError: (error) => console.error('Database pool error:', describeDatabaseError(error)),
    onConnectionError: (error) =>
      console.error('Database connection error:', describeDatabaseError(error)),
  });

  return new PrismaClient({ adapter, transactionOptions: TRANSACTION_OPTIONS });
}

// Reuse one client across module reloads in development and tests so reloads
// don't open additional connection pools. The pool connects lazily on first query.
const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const prisma = globalForPrisma.prisma ?? createPrismaClient();

if (!isProduction) {
  globalForPrisma.prisma = prisma;
}

export async function disconnectDatabase(): Promise<void> {
  await prisma.$disconnect();
}
