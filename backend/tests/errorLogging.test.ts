/**
 * Database-error log lines: method, route pattern, error codes and a fixed P2028 description;
 * never ids, tokens, query strings, request bodies or the driver's own message.
 */
import express from 'express';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Prisma } from '../src/generated/prisma/client.js';
import { errorHandler, routeForLog, transactionErrorDetail } from '../src/middleware/errorHandler.js';

const p2028 = (message: string) =>
  new Prisma.PrismaClientKnownRequestError(`Transaction API error: ${message}`, { code: 'P2028', clientVersion: 'test' });

describe('routeForLog', () => {
  it('uses the matched route pattern for the last segments, without ids or the query string', () => {
    expect(
      routeForLog({ originalUrl: '/api/v1/trips/3f2b6c1e-8d4a-4f5e-9a1b-2c3d4e5f6a7b/ai/chat?x=1', route: { path: '/:tripId/ai/chat' } }),
    ).toBe('/api/v1/trips/:tripId/ai/chat');
    expect(routeForLog({ originalUrl: '/api/v1/ai/itineraries', route: { path: '/itineraries' } })).toBe('/api/v1/ai/itineraries');
  });

  it('masks ids, tokens and e-mail addresses when no route matched', () => {
    expect(routeForLog({ originalUrl: '/api/v1/trips/3f2b6c1e-8d4a-4f5e-9a1b-2c3d4e5f6a7b/ai/chat' })).toBe(
      '/api/v1/trips/:param/ai/chat',
    );
    expect(routeForLog({ originalUrl: '/api/v1/share/AbC123xyzTOKEN_456' })).toBe('/api/v1/share/:param');
    expect(routeForLog({ originalUrl: '/api/v1/users/ayse@example.com?token=abc' })).toBe('/api/v1/users/:param');
    expect(routeForLog({ originalUrl: '/api/v1/ai/itineraries' })).toBe('/api/v1/ai/itineraries');
  });
});

describe('transactionErrorDetail', () => {
  it('names each P2028 variant with fixed text only', () => {
    expect(transactionErrorDetail(p2028('Unable to start a transaction in the given time.'))).toBe(
      'Unable to start a transaction in the given time (maxWait)',
    );
    expect(
      transactionErrorDetail(p2028('Transaction already closed: A query cannot be executed on an expired transaction. The timeout for this transaction was 5000 ms')),
    ).toBe('A query was run on an expired transaction (timeout)');
    expect(transactionErrorDetail(p2028('Transaction not found. Transaction ID is invalid'))).toBe('Transaction not found');
    expect(transactionErrorDetail(p2028('secret-looking text user=ayse@example.com'))).toBe('Transaction API error (other)');
  });

  it('ignores every other error', () => {
    const other = new Prisma.PrismaClientKnownRequestError('Unique constraint', { code: 'P2002', clientVersion: 'test' });
    expect(transactionErrorDetail(other)).toBeUndefined();
    expect(transactionErrorDetail(new Error('Unable to start a transaction in the given time'))).toBeUndefined();
  });
});

describe('errorHandler database log line', () => {
  afterEach(() => vi.restoreAllMocks());

  it('logs method, route pattern, codes and the P2028 variant, and nothing from the request', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const app = express();
    app.use(express.json());
    const router = express.Router();
    router.post('/:tripId/ai/chat', () => {
      throw p2028('Unable to start a transaction in the given time.');
    });
    app.use('/api/v1/trips', router);
    app.use(errorHandler);

    const res = await request(app)
      .post('/api/v1/trips/3f2b6c1e-8d4a-4f5e-9a1b-2c3d4e5f6a7b/ai/chat?email=ayse@example.com')
      .set('Cookie', 'triply_refresh=secret-cookie-value')
      .set('Authorization', 'Bearer secret-token')
      .send({ messages: [{ role: 'user', content: 'private prompt text' }] });

    expect(res.status).toBe(503);
    expect(res.body.code).toBe('DATABASE_UNAVAILABLE');
    expect(log).toHaveBeenCalledTimes(1);
    const line = String(log.mock.calls[0]![0]);
    expect(line).toBe(
      'Database request failed: POST /api/v1/trips/:tripId/ai/chat: PrismaClientKnownRequestError [P2028] (Unable to start a transaction in the given time (maxWait))',
    );
    for (const secret of ['3f2b6c1e', 'ayse@example.com', 'secret-cookie-value', 'secret-token', 'private prompt']) {
      expect(line).not.toContain(secret);
    }
  });

  it('logs non-transaction database errors with their route and codes only', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const app = express();
    app.post('/api/v1/ai/itineraries', () => {
      throw new Error('Connection terminated due to connection timeout');
    });
    app.use(errorHandler);

    expect((await request(app).post('/api/v1/ai/itineraries')).status).toBe(503);
    expect(String(log.mock.calls[0]![0])).toBe('Database request failed: POST /api/v1/ai/itineraries: Error [PG_CONNECT_TIMEOUT]');
  });
});
