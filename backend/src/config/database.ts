import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PrismaPg } from '@prisma/adapter-pg';
import type { PoolConfig } from 'pg';
import { PrismaClient } from '../generated/prisma/client.js';
import { describeDatabaseError } from '../utils/databaseError.js';
import { env, isProduction } from './env.js';

/** Kept low: Supabase Free pooler limits are shared by every instance and dev reload. */
const CONNECTION_TIMEOUT_MS = 5_000;
const IDLE_TIMEOUT_MS = 30_000;
const QUERY_TIMEOUT_MS = 10_000;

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
    max: env.DB_POOL_MAX,
    connectionTimeoutMillis: CONNECTION_TIMEOUT_MS,
    idleTimeoutMillis: IDLE_TIMEOUT_MS,
    query_timeout: QUERY_TIMEOUT_MS,
    ssl: {
      rejectUnauthorized: true,
      ...(caPath ? { ca: readFileSync(resolveCaPath(caPath), 'utf8') } : {}),
    },
  };
}

function createPrismaClient(): PrismaClient {
  const adapter = new PrismaPg(buildPoolConfig(env.DATABASE_URL, env.DB_SSL_CA_PATH), {
    onPoolError: (error) => console.error('Database pool error:', describeDatabaseError(error)),
    onConnectionError: (error) =>
      console.error('Database connection error:', describeDatabaseError(error)),
  });

  return new PrismaClient({ adapter });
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
