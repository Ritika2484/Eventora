import request from 'supertest';
import { expect, it, vi } from 'vitest';
import app from '../src/app.js';

const databaseAccess = vi.hoisted(() => vi.fn());
vi.mock('../src/db.js', () => ({ getPrisma: databaseAccess }));

it('limits login and registration together by client IP before processing bodies', async () => {
  for (let attempt = 0; attempt < 30; attempt++) {
    const action = attempt % 2 === 0 ? 'login' : 'register';
    const response = await request(app)
      .post(`/api/auth/${action}`)
      .set('Content-Type', 'application/json')
      .send('{');

    expect(response.status).toBe(400);
  }

  const blocked = await request(app)
    .post('/api/auth/register')
    .set('Content-Type', 'application/json')
    .send('{');

  expect(blocked.status).toBe(429);
  expect(blocked.body).toEqual({ error: 'Too many authentication attempts.' });
  expect(blocked.headers['retry-after']).toMatch(/^[1-9]\d*$/);
  expect(databaseAccess).not.toHaveBeenCalled();
});
