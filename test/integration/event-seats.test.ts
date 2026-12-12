import { randomBytes, randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import app from '../../src/app.js';
import { signAccessToken } from '../../src/auth/jwt.js';
import { getPrisma } from '../../src/db.js';

const prisma = getPrisma();
const admin = {
  id: randomUUID(),
  email: `seat-admin-${randomUUID()}@example.test`,
  role: 'ADMIN',
} as const;
const attendee = {
  id: randomUUID(),
  email: `seat-attendee-${randomUUID()}@example.test`,
  role: 'USER',
} as const;
const userIds = [admin.id, attendee.id];
const eventIds: string[] = [];
const bookingIds: string[] = [];
const maximumAvailableSeats = 2 ** 31 - 1;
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

async function bookedEventFixture(availableSeats = 8) {
  const id = randomUUID();
  eventIds.push(id);
  const event = await prisma.event.create({
    data: {
      id,
      code: id.replaceAll('-', '').slice(0, 12).toUpperCase(),
      title: `Seat addition fixture ${id}`,
      startsAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      availableSeats,
      ticketPrice: '39.95',
    },
  });
  const bookings = await prisma.booking.createManyAndReturn({
    data: ['39.95', '79.90'].map((totalPrice) => ({
      eventId: id,
      userId: attendee.id,
      totalPrice,
    })),
  });
  bookingIds.push(...bookings.map(({ id: bookingId }) => bookingId));

  return {
    event,
    bookings: bookings.toSorted((a, b) => a.id.localeCompare(b.id)),
  };
}

function addSeats(
  eventId: string,
  body: object,
  token: string | null = adminToken,
) {
  const addition = request(app).post(`/api/events/${eventId}/add-seats`);
  if (token !== null) {
    addition.set('Authorization', `Bearer ${token}`);
  }
  return addition.send(body);
}

async function expectInventory(
  { event, bookings }: Awaited<ReturnType<typeof bookedEventFixture>>,
  availableSeats = event.availableSeats,
) {
  const [storedEvent, storedBookings] = await Promise.all([
    prisma.event.findUnique({ where: { id: event.id } }),
    prisma.booking.findMany({
      where: { eventId: event.id },
      orderBy: { id: 'asc' },
    }),
  ]);
  expect(storedEvent).toEqual({ ...event, availableSeats });
  expect(storedBookings).toEqual(bookings);
}

it.each([0, 8])(
  'adds seats to a booked event with %i available seats and preserves its reservations',
  async (initialSeats) => {
    const fixture = await bookedEventFixture(initialSeats);
    const quantity = 5;
    const availableSeats = initialSeats + quantity;

    const response = await addSeats(fixture.event.id, { quantity });

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      id: fixture.event.id,
      availableSeats,
    });
    await expectInventory(fixture, availableSeats);
  },
);

it.each([
  { reason: 'zero', body: { quantity: 0 } },
  { reason: 'negative', body: { quantity: -1 } },
  { reason: 'fractional', body: { quantity: 1.5 } },
  { reason: 'a numeric string', body: { quantity: '3' } },
  { reason: 'missing', body: {} },
  { reason: 'out of range', body: { quantity: maximumAvailableSeats + 1 } },
])(
  'rejects a quantity that is $reason and preserves inventory and bookings',
  async ({ body }) => {
    const fixture = await bookedEventFixture();

    const response = await addSeats(fixture.event.id, body);

    expect(response.status).toBe(400);
    await expectInventory(fixture);
  },
);

it.each([
  { actor: 'an unauthenticated caller', status: 401 },
  { actor: 'an attendee with a reservation', status: 403 },
])(
  'denies seat additions from $actor and preserves inventory and bookings',
  async ({ status }) => {
    const fixture = await bookedEventFixture();
    const token = status === 401 ? null : attendeeToken;

    const response = await addSeats(fixture.event.id, { quantity: 5 }, token);

    expect(response.status).toBe(status);
    await expectInventory(fixture);
  },
);

it('returns 400 for a malformed event ID', async () => {
  const response = await addSeats('not-a-uuid', { quantity: 5 });

  expect(response.status).toBe(400);
});

it('returns 404 for a missing event', async () => {
  const response = await addSeats(randomUUID(), { quantity: 5 });

  expect(response.status).toBe(404);
  expect(response.body).toEqual({ error: 'Event not found.' });
});

it('returns 404 for a deleted event and preserves its inventory and bookings', async () => {
  const fixture = await bookedEventFixture();
  const event = await prisma.event.update({
    where: { id: fixture.event.id },
    data: { deletedAt: new Date() },
  });

  const response = await addSeats(event.id, { quantity: 5 });

  expect(response.status).toBe(404);
  await expectInventory({ ...fixture, event });
});

it('applies every concurrent addition to the same event and preserves its reservations', async () => {
  const fixture = await bookedEventFixture();
  const quantities = [2, 3, 4, 5];

  const responses = await Promise.all(
    quantities.map((quantity) => addSeats(fixture.event.id, { quantity })),
  );

  expect(responses.map(({ status }) => status)).toEqual([200, 200, 200, 200]);
  const availableSeats = quantities.reduce(
    (total, quantity) => total + quantity,
    fixture.event.availableSeats,
  );
  await expectInventory(fixture, availableSeats);
});

it('rejects the addition that would overflow inventory during concurrent requests', async () => {
  const fixture = await bookedEventFixture(maximumAvailableSeats - 1);

  const responses = await Promise.all([
    addSeats(fixture.event.id, { quantity: 1 }),
    addSeats(fixture.event.id, { quantity: 1 }),
  ]);

  expect(
    responses.map(({ status }) => status).toSorted((a, b) => a - b),
  ).toEqual([200, 409]);
  const accepted = responses.find(({ status }) => status === 200);
  expect(accepted?.body).toMatchObject({
    availableSeats: maximumAvailableSeats,
  });
  await expectInventory(fixture, maximumAvailableSeats);
});
