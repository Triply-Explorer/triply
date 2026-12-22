/**
 * Trusted origins for CORS and CSRF: production accepts only the exact CLIENT_URL origins;
 * a staging backend (APP_ENV=staging) may also accept CLIENT_ORIGIN_PATTERN (Vercel Previews).
 * The database is mocked: no test here reaches PostgreSQL.
 */
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/config/database.js', () => ({
  prisma: { user: { findUnique: vi.fn() }, $queryRaw: vi.fn() },
  disconnectDatabase: vi.fn(),
}));

const PRODUCTION_ORIGIN = 'https://triply.vercel.app';
// The shape of this project's Preview addresses, for a made-up team slug.
const PREVIEW_PATTERN = String.raw`^https://triply-(?:[a-z0-9]{9}|git-[a-z0-9-]{1,63})-triply-team\.vercel\.app$`;
const COMMIT_PREVIEW = 'https://triply-a1b2c3d4e-triply-team.vercel.app';
const BRANCH_PREVIEW = 'https://triply-git-feature-spin-triply-team.vercel.app';

async function loadEnv() {
  vi.resetModules();
  return import('../src/config/env.js');
}

async function loadApp() {
  vi.resetModules();
  return (await import('../src/app.js')).app;
}

function production() {
  vi.stubEnv('NODE_ENV', 'production');
  vi.stubEnv('CLIENT_URL', PRODUCTION_ORIGIN);
}

function staging() {
  vi.stubEnv('NODE_ENV', 'production');
  vi.stubEnv('APP_ENV', 'staging');
  vi.stubEnv('CLIENT_URL', 'https://triply-staging.example.com');
  vi.stubEnv('CLIENT_ORIGIN_PATTERN', PREVIEW_PATTERN);
}

/** POST /auth/refresh without a cookie: 401 once past the origin check, 403 when refused. */
async function refreshFrom(app: Awaited<ReturnType<typeof loadApp>>, origin: string) {
  return request(app).post('/api/v1/auth/refresh').set({ Origin: origin, 'X-Requested-With': 'XMLHttpRequest' });
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('APP_ENV', () => {
  it('defaults to production when NODE_ENV=production', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('APP_ENV', '');
    const { env } = await loadEnv();
    expect(env.APP_ENV).toBe('production');
    expect(env.CLIENT_ORIGIN_PATTERN).toBeUndefined();
  });

  it('defaults to development otherwise', async () => {
    const { env } = await loadEnv();
    expect(env.APP_ENV).toBe('development');
  });

  it('rejects an unknown value', async () => {
    vi.stubEnv('APP_ENV', 'preview');
    await expect(loadEnv()).rejects.toThrow(/Invalid environment configuration/);
  });
});

describe('startup guard for CLIENT_ORIGIN_PATTERN', () => {
  it('refuses to start on production with a pattern (APP_ENV unset)', async () => {
    production();
    vi.stubEnv('CLIENT_ORIGIN_PATTERN', PREVIEW_PATTERN);
    await expect(loadEnv()).rejects.toThrow(/CLIENT_ORIGIN_PATTERN is only allowed when APP_ENV=staging/);
  });

  it.each(['production', 'development'])('refuses to start with APP_ENV=%s and a pattern', async (appEnv) => {
    vi.stubEnv('APP_ENV', appEnv);
    vi.stubEnv('CLIENT_ORIGIN_PATTERN', PREVIEW_PATTERN);
    await expect(loadEnv()).rejects.toThrow(/CLIENT_ORIGIN_PATTERN is only allowed when APP_ENV=staging/);
  });

  it('starts on staging with a pattern', async () => {
    staging();
    const { env } = await loadEnv();
    expect(env.APP_ENV).toBe('staging');
    expect(env.CLIENT_ORIGIN_PATTERN).toBeInstanceOf(RegExp);
  });

  it('treats a blank pattern as unset, so production with a blank value still starts', async () => {
    production();
    vi.stubEnv('CLIENT_ORIGIN_PATTERN', '  ');
    const { env } = await loadEnv();
    expect(env.CLIENT_ORIGIN_PATTERN).toBeUndefined();
  });

  it.each([
    ['unanchored', String.raw`https://triply-.*\.vercel\.app`],
    ['no end anchor', String.raw`^https://triply-[a-z0-9-]+-triply-team\.vercel\.app`],
    ['any Vercel project', String.raw`^https://.*\.vercel\.app$`],
    ['any single-label Vercel host', String.raw`^https://[a-z0-9-]+\.vercel\.app$`],
    ['plain http allowed', String.raw`^https?://triply-[a-z0-9]{9}-triply-team\.vercel\.app$`],
    ['not starting with https', String.raw`^(?:https|http)://triply-[a-z0-9]{9}-triply-team\.vercel\.app$`],
    ['match everything', '^https://.*$'],
    ['invalid regular expression', '^https://triply-(unclosed$'],
  ])('refuses a pattern that is %s', async (_name, pattern) => {
    staging();
    vi.stubEnv('CLIENT_ORIGIN_PATTERN', pattern);
    await expect(loadEnv()).rejects.toThrow(/Invalid environment configuration/);
  });
});

describe('production origins', () => {
  it('accepts the exact production origin for CSRF and CORS', async () => {
    production();
    const app = await loadApp();
    const res = await refreshFrom(app, PRODUCTION_ORIGIN);
    expect(res.status).toBe(401);
    expect(res.body.code).toBe('UNAUTHENTICATED');
    expect(res.headers['access-control-allow-origin']).toBe(PRODUCTION_ORIGIN);
  });

  it.each([COMMIT_PREVIEW, BRANCH_PREVIEW, 'https://evil.vercel.app'])('rejects %s', async (origin) => {
    production();
    const app = await loadApp();
    const res = await refreshFrom(app, origin);
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('FORBIDDEN');
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });
});

describe('staging origins', () => {
  it.each([COMMIT_PREVIEW, BRANCH_PREVIEW, 'https://triply-staging.example.com'])(
    'accepts %s for CSRF and CORS',
    async (origin) => {
      staging();
      const app = await loadApp();
      const res = await refreshFrom(app, origin);
      expect(res.status).toBe(401);
      expect(res.body.code).toBe('UNAUTHENTICATED');
      expect(res.headers['access-control-allow-origin']).toBe(origin);
    },
  );

  it.each([
    ['another Vercel project', 'https://evil.vercel.app'],
    ['another team', 'https://triply-a1b2c3d4e-other-team.vercel.app'],
    ['a prefixed project name', 'https://xtriply-a1b2c3d4e-triply-team.vercel.app'],
    ['a suffix domain', `${COMMIT_PREVIEW}.evil.example.com`],
    ['a dot lookalike', 'https://triply-a1b2c3d4e-triply-teamxvercel.app'],
    ['plain http', COMMIT_PREVIEW.replace('https:', 'http:')],
    ['an explicit port', `${COMMIT_PREVIEW}:8443`],
    ['a path', `${COMMIT_PREVIEW}/login`],
    ['upper case', COMMIT_PREVIEW.toUpperCase()],
    ['the null origin', 'null'],
    ['the production origin (not in staging CLIENT_URL)', PRODUCTION_ORIGIN],
  ])('rejects %s', async (_name, origin) => {
    staging();
    const app = await loadApp();
    const res = await refreshFrom(app, origin);
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('FORBIDDEN');
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('still requires the X-Requested-With header for a Preview origin', async () => {
    staging();
    const app = await loadApp();
    const res = await request(app).post('/api/v1/auth/refresh').set({ Origin: BRANCH_PREVIEW });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('FORBIDDEN');
  });
});
