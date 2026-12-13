import { randomBytes, randomUUID } from 'node:crypto';
import { PrismaPg } from '@prisma/adapter-pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import app from '../../src/app.js';
import { signAccessToken } from '../../src/auth/jwt.js';
import { PrismaClient } from '../../src/generated/prisma/client.js';
import { postgresRowLimit } from './sql-query.js';

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error('Set DATABASE_URL to the test database.');
}

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString }),
  log: [{ emit: 'event', level: 'query' }],
});

vi.mock('../../src/db.js', () => ({ getPrisma: () => prisma }));

const userId = randomUUID();
const otherUserId = randomUUID();
const userWithoutBookingsId = randomUUID();
const userIds = [userId, otherUserId, userWithoutBookingsId];
const fixtures = Array.from({ length: 4 }, (_, index) => {
  const eventId = randomUUID();
  const year = index === 0 ? 2020 : 2030;
  return {
    event: {
      id: eventId,
      code: eventId.replaceAll('-', '').slice(0, 12).toUpperCase(),
      title: `Booking listing concert ${index + 1}`,
      venue: 'Juniper Hall',
      category: 'concerts',
      startsAt: new Date(Date.UTC(year, 5, index + 1)),
      availableSeats: 8,
      ticketPrice: '19.95',
    },
    booking: {
      id: randomUUID(),
      userId,
      eventId,
      quantity: index === 0 ? null : 2,
      totalPrice: '39.90',
      createdAt: new Date(Date.UTC(year, 4, index + 1)),
    },
  };
});

const queries: { query: string; params: string }[] = [];
prisma.$on('query', ({ query, params }) => queries.push({ query, params }));

let token: string;
let tokenWithoutBookings: string;

beforeAll(async () => {
  vi.stubEnv('JWT_SECRET', randomBytes(32).toString('base64url'));
  await prisma.user.createMany({
    data: userIds.map((id) => ({
      id,
      email: `booking-list-${id}@example.test`,
      passwordHash: `private-hash-${id}`,
    })),
  });
  await prisma.event.createMany({ data: fixtures.map(({ event }) => event) });
  await prisma.booking.createMany({
    data: [
      ...fixtures.map(({ booking }) => booking),
      { ...fixtures[0].booking, id: randomUUID(), userId: otherUserId },
    ],
  });
  await prisma.event.update({
    where: { id: fixtures[0].event.id },
    data: { deletedAt: new Date(Date.UTC(2020, 6, 1)), ticketPrice: '54.25' },
  });
  [token, tokenWithoutBookings] = await Promise.all([
    signAccessToken(userId),
    signAccessToken(userWithoutBookingsId),
  ]);
});

beforeEach(() => {
  queries.length = 0;
});

afterAll(async () => {
  const eventIds = fixtures.map(({ event }) => event.id);
  try {
    await prisma.$transaction([
      prisma.booking.deleteMany({ where: { eventId: { in: eventIds } } }),
      prisma.event.deleteMany({ where: { id: { in: eventIds } } }),
      prisma.user.deleteMany({ where: { id: { in: userIds } } }),
    ]);
  } finally {
    vi.unstubAllEnvs();
    await prisma.$disconnect();
  }
});

function expectHistoryRead() {
  expect(queries).toHaveLength(1);
  const [read] = queries;
  expect(read.query).toMatch(/^\s*SELECT\b/i);
  expect(read.query).not.toMatch(/\bCOUNT\s*\(/i);
  return read;
}

function publicBooking({ booking, event }: (typeof fixtures)[number]) {
  return {
    id: booking.id,
    quantity: booking.quantity,
    totalPrice: booking.totalPrice,
    createdAt: booking.createdAt.toISOString(),
    event: {
      id: event.id,
      title: event.title,
      startsAt: event.startsAt.toISOString(),
    },
  };
}

it('returns only the signed-in user’s booking history with event details in one bounded read', async () => {
  const response = await request(app)
    .get('/api/bookings/me')
    .set('Authorization', `Bearer ${token}`);

  expect(response.status).toBe(200);
  expect(response.body).toEqual(fixtures.toReversed().map(publicBooking));

  expect(postgresRowLimit(expectHistoryRead())).toBe(20);
});

it.each([1, 2])(
  'bounds the booking history query for page %i',
  async (page) => {
    const limit = 2;
    const response = await request(app)
      .get('/api/bookings/me')
      .query({ page, limit })
      .set('Authorization', `Bearer ${token}`);

    expect(response.status).toBe(200);
    const bookingRead = expectHistoryRead();
    expect(bookingRead.query).toMatch(
      /\bFROM\s+(?:(?:"[^"]+"|\w+)\.)?"?bookings\b/i,
    );
    expect(postgresRowLimit(bookingRead)).toBe(limit);
    const offset = (page - 1) * limit;
    expect(response.body).toEqual(
      fixtures
        .toReversed()
        .slice(offset, offset + limit)
        .map(publicBooking),
    );
  },
);

it('returns an empty list for a signed-in user without bookings', async () => {
  const response = await request(app)
    .get('/api/bookings/me')
    .query({ userId: otherUserId })
    .set('Authorization', `Bearer ${tokenWithoutBookings}`);

  expect(response.status).toBe(200);
  expect(response.body).toEqual([]);
  expectHistoryRead();
});

it('rejects excessive booking page sizes before querying', async () => {
  const response = await request(app)
    .get('/api/bookings/me')
    .query({ limit: 51 })
    .set('Authorization', `Bearer ${token}`);

  expect(response.status).toBe(400);
  expect(response.body).toEqual({ error: 'Invalid booking pagination.' });
  expect(queries).toHaveLength(0);
});

it.each([
  { reason: 'missing', authorization: undefined },
  { reason: 'invalid', authorization: 'Bearer invalid-token' },
])(
  'rejects a $reason token before querying bookings',
  async ({ authorization }) => {
    const history = request(app).get('/api/bookings/me');
    const response = await (authorization
      ? history.set('Authorization', authorization)
      : history);

    expect(response.status).toBe(401);
    expect(response.body).toEqual({ error: 'Unauthorized.' });
    expect(response.headers['www-authenticate']).toBe('Bearer');
    expect(queries).toHaveLength(0);
  },
);
