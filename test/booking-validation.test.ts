import { randomBytes, randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import app from '../src/app.js';
import { signAccessToken } from '../src/auth/jwt.js';
import { bookingRequestSchema } from '../src/bookings/booking.validation.js';

const databaseOperation = vi.hoisted(() =>
  vi.fn(() => {
    throw new Error(
      'An invalid booking must be rejected before database operations.',
    );
  }),
);

vi.mock('../src/db.js', () => {
  const model = new Proxy({}, { get: () => databaseOperation });
  const client = new Proxy(
    {},
    {
      get: (_target, property) =>
        typeof property === 'string' && property.startsWith('$')
          ? databaseOperation
          : model,
    },
  );

  return { getPrisma: () => client };
});

const eventId = randomUUID();
let token: string;

beforeAll(async () => {
  vi.stubEnv('JWT_SECRET', randomBytes(32).toString('base64url'));
  token = await signAccessToken(randomUUID());
});

beforeEach(() => {
  databaseOperation.mockClear();
});

afterAll(() => {
  vi.unstubAllEnvs();
});

it('accepts a positive whole-number ticket quantity', () => {
  const body = { eventId, quantity: 2 };

  expect(bookingRequestSchema.safeParse(body)).toEqual({
    success: true,
    data: body,
  });
});

it.each([
  { reason: 'zero', body: { quantity: 0 } },
  { reason: 'negative', body: { quantity: -2 } },
  { reason: 'fractional', body: { quantity: 1.5 } },
  { reason: 'missing', body: {} },
  { reason: 'non-numeric', body: { quantity: 'many' } },
  { reason: 'a numeric string', body: { quantity: '2' } },
])(
  'rejects a ticket quantity that is $reason before any database operation',
  async ({ body }) => {
    const response = await request(app)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${token}`)
      .send({ eventId, ...body });

    expect(databaseOperation).not.toHaveBeenCalled();
    expect(response.status).toBe(400);
  },
);

it('rejects a client-supplied booking total before any database operation', async () => {
  const response = await request(app)
    .post(`/api/events/${eventId}/book`)
    .set('Authorization', `Bearer ${token}`)
    .send({ quantity: 2, totalPrice: '0.01' });

  expect(databaseOperation).not.toHaveBeenCalled();
  expect(response.status).toBe(400);
});

it.each([
  {
    reason: 'oversized',
    status: 413,
    body: '{"quantity":2}' + ' '.repeat(100 * 1024),
  },
  { reason: 'malformed', status: 400, body: '{"quantity":2' },
])(
  'rejects a $reason JSON booking body before any database operation',
  async ({ status, body }) => {
    const response = await request(app)
      .post(`/api/events/${eventId}/book`)
      .set('Authorization', `Bearer ${token}`)
      .set('Content-Type', 'application/json')
      .send(body);

    expect(response.status).toBe(status);
    expect(response.body).toEqual({ error: 'Invalid booking request.' });
    expect(databaseOperation).not.toHaveBeenCalled();
  },
);

it('rejects a client-supplied booking owner before any database operation', async () => {
  const response = await request(app)
    .post('/api/bookings')
    .set('Authorization', `Bearer ${token}`)
    .send({ eventId, quantity: 2, userId: randomUUID() });

  expect(response.status).toBe(400);
  expect(response.body).toEqual({ error: 'Invalid booking request.' });
  expect(databaseOperation).not.toHaveBeenCalled();
});

it('rejects an oversized idempotency key before any database operation', async () => {
  const response = await request(app)
    .post(`/api/events/${eventId}/book`)
    .set('Authorization', `Bearer ${token}`)
    .set('Idempotency-Key', 'a'.repeat(256))
    .send({ quantity: 2 });

  expect(response.status).toBe(400);
  expect(response.body).toEqual({ error: 'Invalid idempotency key.' });
  expect(databaseOperation).not.toHaveBeenCalled();
});

it('rejects unauthenticated cancellation before reading or changing a booking', async () => {
  const response = await request(app).post(
    `/api/bookings/${randomUUID()}/cancel`,
  );

  expect(response.status).toBe(401);
  expect(response.body).toEqual({ error: 'Unauthorized.' });
  expect(response.headers['www-authenticate']).toBe('Bearer');
  expect(databaseOperation).not.toHaveBeenCalled();
});
