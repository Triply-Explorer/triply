import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Replace the real Prisma client: these tests never touch a database.
const queryRaw = vi.hoisted(() => vi.fn());
vi.mock('../src/config/database.js', () => ({
  prisma: { $queryRaw: queryRaw },
  disconnectDatabase: vi.fn(),
}));

const { app } = await import('../src/app.js');

const SECRET_URL = 'postgresql://postgres.abcdefgh:SuperSecret123@db.internal.example.com:6543/postgres';

/** Mimics a Prisma driver-adapter error whose message leaks connection details. */
function leakyDatabaseError(): Error {
  const error = new Error(`Can't reach database at ${SECRET_URL}`) as Error & Record<string, unknown>;
  error.name = 'PrismaClientKnownRequestError';
  error['code'] = 'P2010';
  error['meta'] = {
    driverAdapterError: {
      name: 'DriverAdapterError',
      cause: { kind: 'AuthenticationFailed', reason: 'password authentication failed for user postgres.abcdefgh' },
    },
  };
  return error;
}

describe('GET /api/v1/health/db', () => {
  let consoleError: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    queryRaw.mockReset();
    consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    consoleError.mockRestore();
  });

  it('returns 200 when SELECT 1 succeeds', async () => {
    queryRaw.mockResolvedValue([{ '?column?': 1 }]);

    const res = await request(app).get('/api/v1/health/db');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      success: true,
      message: 'Database connection is healthy',
      data: { status: 'connected' },
    });
    expect(queryRaw).toHaveBeenCalledTimes(1);
  });

  it('runs a read-only SELECT 1', async () => {
    queryRaw.mockResolvedValue([{ '?column?': 1 }]);

    await request(app).get('/api/v1/health/db');

    const [strings] = queryRaw.mock.calls[0] as [TemplateStringsArray];
    expect(strings.join('').trim()).toBe('SELECT 1');
  });

  it('returns 503 when the database query fails', async () => {
    queryRaw.mockRejectedValue(leakyDatabaseError());

    const res = await request(app).get('/api/v1/health/db');

    expect(res.status).toBe(503);
    expect(res.body).toEqual({
      success: false,
      message: 'Database connection unavailable',
      code: 'DATABASE_UNAVAILABLE',
    });
  });

  it('returns 503 when the connection times out', async () => {
    queryRaw.mockRejectedValue(Object.assign(new Error('timeout exceeded when trying to connect'), { code: 'ETIMEDOUT' }));

    const res = await request(app).get('/api/v1/health/db');

    expect(res.status).toBe(503);
    expect(res.body.success).toBe(false);
  });

  it('never exposes credentials, hosts, internal errors or stack traces', async () => {
    queryRaw.mockRejectedValue(leakyDatabaseError());

    const res = await request(app).get('/api/v1/health/db');

    for (const secret of ['SuperSecret123', 'db.internal.example.com', 'abcdefgh', 'postgresql://', 'P2010', 'stack']) {
      expect(res.text).not.toContain(secret);
    }
  });

  it('logs only a sanitized summary of the failure', async () => {
    queryRaw.mockRejectedValue(leakyDatabaseError());

    await request(app).get('/api/v1/health/db');

    const logged = consoleError.mock.calls.flat().map(String).join(' ');
    expect(logged).toContain('P2010');
    expect(logged).toContain('AuthenticationFailed');
    expect(logged).not.toContain('SuperSecret123');
    expect(logged).not.toContain('db.internal.example.com');
    expect(logged).not.toContain('abcdefgh');
  });

  it('does not affect GET /api/v1/health when the database is down', async () => {
    queryRaw.mockRejectedValue(leakyDatabaseError());

    const res = await request(app).get('/api/v1/health');

    expect(res.status).toBe(200);
    expect(res.body.message).toBe('Triply API is running');
    expect(queryRaw).not.toHaveBeenCalled();
  });
});
