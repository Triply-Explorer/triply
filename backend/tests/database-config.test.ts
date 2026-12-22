import { X509Certificate } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { buildPoolConfig, prisma, resolveCaPath, TRANSACTION_OPTIONS } from '../src/config/database.js';
import { env } from '../src/config/env.js';

const POOLER_URL =
  'postgresql://user:p%40ss@pooler.example.com:6543/postgres?pgbouncer=true&sslmode=disable&sslrootcert=x.crt';

describe('buildPoolConfig', () => {
  const tempDir = mkdtempSync(join(tmpdir(), 'triply-ca-'));

  afterAll(() => {
    rmSync(tempDir, { recursive: true, force: true });
  });

  it('always verifies TLS, even if the URL asks to disable it', () => {
    const config = buildPoolConfig(POOLER_URL);

    expect(config.ssl).toEqual({ rejectUnauthorized: true });
    expect(config.connectionString).not.toMatch(/sslmode|sslrootcert/);
  });

  it('keeps credentials encoding and unrelated URL parameters', () => {
    const config = buildPoolConfig(POOLER_URL);

    expect(config.connectionString).toBe('postgresql://user:p%40ss@pooler.example.com:6543/postgres?pgbouncer=true');
  });

  it('applies pool limits and timeouts', () => {
    const config = buildPoolConfig(POOLER_URL);

    expect(config.max).toBe(5);
    // The post-idle reconnect (TCP + TLS + pooler auth) must fit comfortably in the budget.
    expect(config.connectionTimeoutMillis).toBe(15_000);
    expect(config.idleTimeoutMillis).toBe(120_000);
    expect(config.query_timeout).toBe(10_000);
    expect(config.keepAlive).toBe(true);
    expect(config.keepAliveInitialDelayMillis).toBe(10_000);
  });

  it('loads a custom CA certificate when a path is given', () => {
    const caPath = join(tempDir, 'ca.crt');
    writeFileSync(caPath, 'TEST CA');

    expect(buildPoolConfig(POOLER_URL, caPath).ssl).toEqual({ rejectUnauthorized: true, ca: 'TEST CA' });
  });

  it('resolves relative CA paths against backend/, independent of the working directory', () => {
    const backendRoot = fileURLToPath(new URL('..', import.meta.url));
    const originalCwd = process.cwd();

    try {
      process.chdir(tempDir);
      expect(resolveCaPath('certs/supabase-ca-2021.crt')).toBe(join(backendRoot, 'certs', 'supabase-ca-2021.crt'));
      const ssl = buildPoolConfig(POOLER_URL, 'certs/supabase-ca-2021.crt').ssl as { ca: string };
      expect(ssl.ca).toContain('BEGIN CERTIFICATE');
    } finally {
      process.chdir(originalCwd);
    }
  });

  it('keeps absolute CA paths unchanged', () => {
    const absolute = join(tempDir, 'ca.crt');

    expect(resolveCaPath(absolute)).toBe(absolute);
  });
});

describe('bundled Supabase root CA', () => {
  it('is the verified Supabase Root 2021 CA', () => {
    const cert = new X509Certificate(readFileSync(resolveCaPath('certs/supabase-ca-2021.crt')));

    expect(cert.ca).toBe(true);
    expect(cert.subject).toContain('CN=Supabase Root 2021 CA');
    expect(cert.fingerprint256).toBe(
      '80:70:25:AD:50:D4:ED:21:9D:2C:9C:7D:29:9C:00:4F:82:4E:B0:0C:F7:F6:5A:FE:F6:07:D0:7B:72:E6:CA:FA',
    );
  });
});

describe('prisma client', () => {
  it('is reused across module reloads outside production', async () => {
    vi.resetModules();
    const reloaded = await import('../src/config/database.js');

    expect(reloaded.prisma).toBe(prisma);
  });
});

describe('transaction defaults', () => {
  it('wait as long for a connection as the pool does, so a slow handshake does not raise P2028', () => {
    expect(TRANSACTION_OPTIONS).toEqual({ maxWait: 15_000, timeout: 10_000 });
    expect(TRANSACTION_OPTIONS.maxWait).toBeGreaterThanOrEqual(env.DB_CONNECTION_TIMEOUT_MS);
  });

  it('stay short: a single slow query hits query_timeout before the transaction timeout', () => {
    expect(TRANSACTION_OPTIONS.timeout).toBeGreaterThanOrEqual(env.DB_QUERY_TIMEOUT_MS);
    expect(TRANSACTION_OPTIONS.timeout).toBeLessThanOrEqual(10_000);
  });
});
