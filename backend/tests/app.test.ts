import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { app } from '../src/app.js';

describe('GET /api/v1/health', () => {
  it('returns HTTP 200', async () => {
    const res = await request(app).get('/api/v1/health');

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/application\/json/);
  });

  it('returns the expected JSON body', async () => {
    const res = await request(app).get('/api/v1/health');

    expect(res.body).toEqual({
      success: true,
      message: 'Triply API is running',
      timestamp: expect.any(String),
    });
    expect(new Date(res.body.timestamp).toISOString()).toBe(res.body.timestamp);
  });

  it('sets security headers', async () => {
    const res = await request(app).get('/api/v1/health');

    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it('allows the configured client origin via CORS', async () => {
    const res = await request(app)
      .get('/api/v1/health')
      .set('Origin', 'http://localhost:5173');

    expect(res.headers['access-control-allow-origin']).toBe('http://localhost:5173');
  });

  it('does not allow an unknown origin via CORS', async () => {
    const res = await request(app)
      .get('/api/v1/health')
      .set('Origin', 'http://evil.example.com');

    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });
});

describe('unknown routes', () => {
  it('return HTTP 404 with a JSON error', async () => {
    const res = await request(app).get('/api/v1/does-not-exist');

    expect(res.status).toBe(404);
    expect(res.headers['content-type']).toMatch(/application\/json/);
    expect(res.body).toMatchObject({
      success: false,
      message: 'Route not found: GET /api/v1/does-not-exist',
      code: 'ROUTE_NOT_FOUND',
    });
  });

  it('return 404 for unversioned API paths', async () => {
    const res = await request(app).get('/api/health');

    expect(res.status).toBe(404);
    expect(res.body.success).toBe(false);
  });
});

describe('request body handling', () => {
  it('rejects malformed JSON with HTTP 400', async () => {
    const res = await request(app)
      .post('/api/v1/health')
      .set('Content-Type', 'application/json')
      .send('{"broken": ');

    expect(res.status).toBe(400);
    expect(res.headers['content-type']).toMatch(/application\/json/);
    expect(res.body).toMatchObject({
      success: false,
      message: 'Malformed JSON in request body',
    });
  });

  it('rejects bodies over the size limit with HTTP 413', async () => {
    const res = await request(app)
      .post('/api/v1/health')
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ data: 'x'.repeat(200 * 1024) }));

    expect(res.status).toBe(413);
    expect(res.body).toMatchObject({ success: false, code: 'PAYLOAD_TOO_LARGE' });
  });
});

describe('production mode', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it('does not expose stack traces', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.resetModules();
    const { app: prodApp } = await import('../src/app.js');

    const res = await request(prodApp)
      .post('/api/v1/health')
      .set('Content-Type', 'application/json')
      .send('{"broken": ');

    expect(res.status).toBe(400);
    expect(res.body).toEqual({
      success: false,
      message: 'Malformed JSON in request body',
      code: 'MALFORMED_JSON',
    });
  });
});
