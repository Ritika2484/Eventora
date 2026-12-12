import { randomBytes, randomUUID } from 'node:crypto';
import { PrismaPg } from '@prisma/adapter-pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import app from '../../src/app.js';
import { signAccessToken } from '../../src/auth/jwt.js';
import { PrismaClient } from '../../src/generated/prisma/client.js';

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

const queries: string[] = [];
prisma.$on('query', ({ query }) => queries.push(query));

let token: string;
let tokenWithoutBookings: string;

beforeAll(async () => {
  vi.stubEnv('JWT_SECRET', randomBytes(32).toString('base64url'));
  await prisma.user.createMany({
    data: userIds.map((id) => ({
      id,
      email: `booking-list-${id}@example.test`,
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

it('returns only the signed-in user’s booking history with event details in at most two reads', async () => {
  const response = await request(app)
    .get('/api/bookings/me')
    .set('Authorization', `Bearer ${token}`);

  expect(response.status).toBe(200);
  expect(response.body).toEqual(
    fixtures.toReversed().map(({ booking, event }) => ({
      id: booking.id,
      quantity: booking.quantity,
      totalPrice: booking.totalPrice,
      createdAt: booking.createdAt.toISOString(),
      event: {
        id: event.id,
        title: event.title,
        startsAt: event.startsAt.toISOString(),
      },
    })),
  );

  const reads = queries.filter((query) => /\bSELECT\b/i.test(query));
  expect(reads.length).toBeGreaterThanOrEqual(1);
  expect(reads.length).toBeLessThanOrEqual(2);
});

it('returns an empty list for a signed-in user without bookings', async () => {
  const response = await request(app)
    .get('/api/bookings/me')
    .query({ userId: otherUserId })
    .set('Authorization', `Bearer ${tokenWithoutBookings}`);

  expect(response.status).toBe(200);
  expect(response.body).toEqual([]);
});

it('rejects an unauthenticated request before querying bookings', async () => {
  const response = await request(app).get('/api/bookings/me');

  expect(response.status).toBe(401);
  expect(response.headers['www-authenticate']).toBe('Bearer');
  expect(queries).toHaveLength(0);
});
