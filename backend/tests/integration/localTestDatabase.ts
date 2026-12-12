/**
 * Safety guard for the opt-in database integration suite and its Prisma config.
 *
 * The integration suite writes to and migrates a database, so it must only ever
 * reach a disposable, local PostgreSQL instance. It reads ONE variable,
 * TRIPLY_TEST_DATABASE_URL, and refuses anything that could be a shared or
 * production database:
 *
 * - the host must be loopback (localhost, 127.0.0.1 or ::1);
 * - the database name must contain "test";
 * - the URL must differ from DATABASE_URL and DIRECT_URL, if those are set.
 *
 * It never loads .env and never falls back to DATABASE_URL or DIRECT_URL.
 */

export const TEST_DATABASE_URL_VARIABLE = 'TRIPLY_TEST_DATABASE_URL';

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

export class UnsafeTestDatabaseError extends Error {
  constructor(reason: string) {
    super(`Refusing to use the test database: ${reason}`);
    this.name = 'UnsafeTestDatabaseError';
  }
}

/** Validates a candidate URL. Error messages never include the URL itself (it may hold a password). */
export function assertLocalTestDatabaseUrl(
  rawUrl: string,
  env: NodeJS.ProcessEnv = process.env,
): string {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new UnsafeTestDatabaseError(`${TEST_DATABASE_URL_VARIABLE} is not a valid URL.`);
  }

  if (url.protocol !== 'postgresql:' && url.protocol !== 'postgres:') {
    throw new UnsafeTestDatabaseError('the URL must use the postgresql:// scheme.');
  }
  if (!LOOPBACK_HOSTS.has(url.hostname.toLowerCase())) {
    throw new UnsafeTestDatabaseError('the host must be localhost, 127.0.0.1 or ::1.');
  }

  const databaseName = decodeURIComponent(url.pathname.replace(/^\//, ''));
  if (!/test/i.test(databaseName)) {
    throw new UnsafeTestDatabaseError('the database name must contain "test".');
  }

  for (const name of ['DATABASE_URL', 'DIRECT_URL'] as const) {
    const other = env[name];
    if (other !== undefined && other.trim() === rawUrl.trim()) {
      throw new UnsafeTestDatabaseError(`the URL must not equal ${name}.`);
    }
  }

  return rawUrl;
}

/** Returns the validated URL, or undefined when the variable is not set (suite disabled). */
export function readLocalTestDatabaseUrl(env: NodeJS.ProcessEnv = process.env): string | undefined {
  const raw = env[TEST_DATABASE_URL_VARIABLE];
  if (raw === undefined || raw.trim() === '') {
    return undefined;
  }
  return assertLocalTestDatabaseUrl(raw, env);
}
