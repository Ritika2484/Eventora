import { randomBytes, randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import app from '../../src/app.js';
import { signAccessToken } from '../../src/auth/jwt.js';
import { getPrisma } from '../../src/db.js';
import type { Booking } from '../../src/generated/prisma/client.js';

const prisma = getPrisma();
const admin = {
  id: randomUUID(),
  email: `event-deletion-admin-${randomUUID()}@example.test`,
  role: 'ADMIN',
} as const;
const attendee = {
  id: randomUUID(),
  email: `event-deletion-attendee-${randomUUID()}@example.test`,
  role: 'USER',
} as const;
const userIds = [admin.id, attendee.id];
const eventIds: string[] = [];
const bookingIds: string[] = [];
let adminToken: string;
let attendeeToken: string;

beforeAll(async () => {
  vi.stubEnv('JWT_SECRET', randomBytes(32).toString('base64url'));
  await prisma.user.createMany({ data: [admin, attendee] });
  [adminToken, attendeeToken] = await Promise.all([
    signAccessToken(admin.id),
    signAccessToken(attendee.id),
  ]);
});

afterAll(async () => {
  try {
    await prisma.$transaction([
      prisma.booking.deleteMany({
        where: {
          OR: [
            { id: { in: bookingIds } },
            { eventId: { in: eventIds } },
            { userId: { in: userIds } },
          ],
        },
      }),
      prisma.event.deleteMany({ where: { id: { in: eventIds } } }),
      prisma.user.deleteMany({ where: { id: { in: userIds } } }),
    ]);
  } finally {
    vi.unstubAllEnvs();
    await prisma.$disconnect();
  }
});

function createEventFixture(title: string, category: string, daysFromNow = 7) {
  const id = randomUUID();
  eventIds.push(id);
  return prisma.event.create({
    data: {
      id,
      code: id.replaceAll('-', '').slice(0, 12).toUpperCase(),
      title,
      category,
      startsAt: new Date(Date.now() + daysFromNow * 24 * 60 * 60 * 1000),
      availableSeats: 8,
      ticketPrice: '39.95',
    },
  });
}

async function bookedEventFixture(
  title = 'Booked concert',
  category = 'live-music',
) {
  const event = await createEventFixture(title, category);
  const bookings = await prisma.booking.createManyAndReturn({
    data: ['39.95', '79.90'].map((totalPrice) => ({
      eventId: event.id,
      userId: attendee.id,
      totalPrice,
    })),
  });
  bookingIds.push(...bookings.map(({ id }) => id));
  return {
    event,
    bookings: bookings.toSorted((a, b) => a.id.localeCompare(b.id)),
  };
}

function deleteEvent(eventId: string, token: string | null = adminToken) {
  const deletion = request(app).delete(`/api/events/${eventId}`);
  if (token !== null) {
    deletion.set('Authorization', `Bearer ${token}`);
  }
  return deletion;
}

async function expectBookingHistory(
  eventId: string,
  bookings: readonly Booking[],
) {
  await expect(
    prisma.booking.findMany({ where: { eventId }, orderBy: { id: 'asc' } }),
  ).resolves.toEqual(bookings);
}

async function expectDiscoveredEvents(
  category: string,
  search: string,
  ids: string[],
) {
  const [listing, searchResults] = await Promise.all([
    request(app)
      .get('/api/events')
      .set('Authorization', `Bearer ${attendeeToken}`)
      .query({ category }),
    request(app)
      .get('/api/events/search')
      .set('Authorization', `Bearer ${attendeeToken}`)
      .query({ search }),
  ]);

  for (const response of [listing, searchResults]) {
    expect(response.status).toBe(200);
    expect(Array.isArray(response.body)).toBe(true);
    const events = response.body as { id: string }[];
    expect(events.map(({ id }) => id)).toEqual(ids);
  }
}

it('allows an administrator to hide a booked event from discovery while preserving its booking history', async () => {
  const search = `Festival-${randomUUID()}`;
  const category = `deletion-${randomUUID()}`;
  const { event, bookings } = await bookedEventFixture(
    `${search} booked concert`,
    category,
  );
  const active = await createEventFixture(
    `${search} active concert`,
    category,
    8,
  );
  await expectDiscoveredEvents(category, search, [event.id, active.id]);

  const response = await deleteEvent(event.id);

  expect(response.status).toBe(204);
  expect(response.text).toBe('');
  const stored = await prisma.event.findUniqueOrThrow({
    where: { id: event.id },
  });
  expect(stored.deletedAt).toBeInstanceOf(Date);
  expect(stored).toEqual({ ...event, deletedAt: stored.deletedAt });
  await expectBookingHistory(event.id, bookings);
  await expectDiscoveredEvents(category, search, [active.id]);
});

it.each([
  { actor: 'an unauthenticated caller', status: 401 },
  { actor: 'an attendee with a booking', status: 403 },
])(
  'rejects deletion by $actor and preserves the event and bookings',
  async ({ status }) => {
    const { event, bookings } = await bookedEventFixture();
    const token = status === 401 ? null : attendeeToken;

    const response = await deleteEvent(event.id, token);

    expect(response.status).toBe(status);
    await expect(
      prisma.event.findUnique({ where: { id: event.id } }),
    ).resolves.toEqual(event);
    await expectBookingHistory(event.id, bookings);
  },
);

it('returns 404 for a nonexistent event', async () => {
  const response = await deleteEvent(randomUUID());

  expect(response.status).toBe(404);
  expect(response.body).toEqual({ error: 'Event not found.' });
});

it('returns 404 for an already-deleted event and preserves its deletion timestamp', async () => {
  const { event, bookings } = await bookedEventFixture();
  const deleted = await prisma.event.update({
    where: { id: event.id },
    data: { deletedAt: new Date() },
  });

  const response = await deleteEvent(event.id);

  expect(response.status).toBe(404);
  await expect(
    prisma.event.findUnique({ where: { id: event.id } }),
  ).resolves.toEqual(deleted);
  await expectBookingHistory(event.id, bookings);
});
