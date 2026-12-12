import { afterEach, describe, expect, it, vi } from 'vitest';

async function loadEnv() {
  vi.resetModules();
  return import('../src/config/env.js');
}

describe('environment validation', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('parses valid values', async () => {
    vi.stubEnv('PORT', '8080');
    vi.stubEnv('CLIENT_URL', 'http://localhost:5173, https://triply.example.com');

    const { env } = await loadEnv();

    expect(env.PORT).toBe(8080);
    expect(env.CLIENT_URL).toEqual(['http://localhost:5173', 'https://triply.example.com']);
  });

  it('normalises client URLs to origins so CORS matches browser Origin headers', async () => {
    vi.stubEnv('CLIENT_URL', 'http://localhost:5173/');

    const { env } = await loadEnv();

    expect(env.CLIENT_URL).toEqual(['http://localhost:5173']);
  });

  it('rejects non-http(s) client URLs', async () => {
    vi.stubEnv('CLIENT_URL', 'ftp://localhost:5173');

    await expect(loadEnv()).rejects.toThrow(/Invalid environment configuration/);
  });

  it('rejects an invalid port', async () => {
    vi.stubEnv('PORT', 'not-a-number');

    await expect(loadEnv()).rejects.toThrow(/Invalid environment configuration/);
  });

  it('rejects an invalid client URL', async () => {
    vi.stubEnv('CLIENT_URL', 'not-a-url');

    await expect(loadEnv()).rejects.toThrow(/Invalid environment configuration/);
  });

  it('rejects an unknown NODE_ENV', async () => {
    vi.stubEnv('NODE_ENV', 'staging');

    await expect(loadEnv()).rejects.toThrow(/Invalid environment configuration/);
  });
});

describe('database environment validation', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('accepts postgresql:// and postgres:// URLs and applies defaults', async () => {
    vi.stubEnv('DATABASE_URL', 'postgres://u:p@pooler.example.com:6543/postgres?pgbouncer=true');
    vi.stubEnv('DIRECT_URL', 'postgresql://u:p@pooler.example.com:5432/postgres');

    const { env } = await loadEnv();

    expect(env.DATABASE_URL).toBe('postgres://u:p@pooler.example.com:6543/postgres?pgbouncer=true');
    expect(env.DIRECT_URL).toBe('postgresql://u:p@pooler.example.com:5432/postgres');
    expect(env.DB_POOL_MAX).toBe(5);
    expect(env.DB_SSL_CA_PATH).toBeUndefined();
  });

  it('treats DIRECT_URL as optional (only the Prisma CLI needs it)', async () => {
    const { env } = await loadEnv();

    expect(env.DIRECT_URL).toBeUndefined();
  });

  it('requires DATABASE_URL', async () => {
    vi.stubEnv('DATABASE_URL', undefined);

    await expect(loadEnv()).rejects.toThrow(/DATABASE_URL is required/);
  });

  it.each([
    ['a non-postgres scheme', 'mysql://u:p@host:3306/db'],
    ['an unparseable value', 'not a url'],
    ['an empty value', ''],
  ])('rejects DATABASE_URL with %s', async (_label, value) => {
    vi.stubEnv('DATABASE_URL', value);

    await expect(loadEnv()).rejects.toThrow(/DATABASE_URL must be a valid postgresql:\/\/ connection string/);
  });

  it('rejects an invalid DIRECT_URL', async () => {
    vi.stubEnv('DIRECT_URL', 'https://example.com');

    await expect(loadEnv()).rejects.toThrow(/DIRECT_URL must be a valid postgresql/);
  });

  it.each(['0', '21', 'abc'])('rejects DB_POOL_MAX=%s', async (value) => {
    vi.stubEnv('DB_POOL_MAX', value);

    await expect(loadEnv()).rejects.toThrow(/Invalid environment configuration/);
  });

  it('never echoes connection string values in validation errors', async () => {
    vi.stubEnv('DATABASE_URL', 'mysql://admin:TopSecretPw@secret-host.example.com:3306/db');
    vi.stubEnv('DIRECT_URL', 'ftp://admin:OtherSecretPw@other-host.example.com/db');

    const error = await loadEnv().catch((e: unknown) => e);

    expect(error).toBeInstanceOf(Error);
    const message = (error as Error).message;
    for (const secret of ['TopSecretPw', 'secret-host', 'OtherSecretPw', 'other-host', 'admin']) {
      expect(message).not.toContain(secret);
    }
  });
});
