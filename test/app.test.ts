import request from 'supertest';
import { expect, it } from 'vitest';
import app from '../src/app.js';

it('returns 404 for an unregistered route', async () => {
  const response = await request(app).get('/unregistered-route');

  expect(response.status).toBe(404);
});
