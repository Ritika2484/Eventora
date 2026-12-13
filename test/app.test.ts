import request from 'supertest';
import { expect, it, vi } from 'vitest';
import app from '../src/app.js';

it('returns 200 for GET /api/health', async () => {
  const response = await request(app).get('/api/health');

  expect(response.status).toBe(200);
});

it.each([
  { path: '/api/health', status: 200 },
  { path: '/api/missing', status: 404 },
])('sets security headers on a $status response', async ({ path, status }) => {
  const response = await request(app).get(path);

  expect(response.status).toBe(status);
  expect(response.headers['x-content-type-options']).toBe('nosniff');
  expect(response.headers['x-frame-options']).toBe('DENY');
  expect(response.headers['referrer-policy']).toBe('no-referrer');
  expect(response.headers['content-security-policy']).toContain(
    "frame-ancestors 'none'",
  );
  expect(response.headers['cache-control']).toBe('no-store');
  expect(response.headers['x-powered-by']).toBeUndefined();
});

it('advertises HSTS in production', async () => {
  vi.stubEnv('NODE_ENV', 'production');
  try {
    const response = await request(app).get('/api/health');

    expect(response.headers['strict-transport-security']).toBe(
      'max-age=31536000',
    );
  } finally {
    vi.unstubAllEnvs();
  }
});
