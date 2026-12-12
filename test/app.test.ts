import request from 'supertest';
import { expect, it } from 'vitest';
import app from '../src/app.js';

it('returns 200 for GET /api/health', async () => {
  const response = await request(app).get('/api/health');

  expect(response.status).toBe(200);
});
