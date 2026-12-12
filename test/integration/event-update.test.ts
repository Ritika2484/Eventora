import { randomBytes, randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import app from '../../src/app.js';
import { signAccessToken } from '../../src/auth/jwt.js';
import { getPrisma } from '../../src/db.js';
import {
  Prisma,
  type Booking,
  type Event,
} from '../../src/generated/prisma/client.js';

const prisma = getPrisma();
const admin = {
  id: randomUUID(),
  email: `event-update-admin-${randomUUID()}@example.test`,
  role: 'ADMIN',
} as const;
const attendee = {
  id: randomUUID(),
  email: `event-update-attendee-${randomUUID()}@example.test`,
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

function newEventCode() {
  return randomUUID().replaceAll('-', '').slice(0, 12).toUpperCase();
}

function eventFixture() {
  const id = randomUUID();
  eventIds.push(id);
  return {
    id,
    code: newEventCode(),
    title: `Event update fixture ${id}`,
    startsAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
    venue: 'Riverside Hall',
    category: 'live-music',
    availableSeats: 8,
    ticketPrice: '39.95',
  };
}

async function createBookedEvent() {
  const event = await prisma.event.create({ data: eventFixture() });
  const bookings = await prisma.booking.createManyAndReturn({
    data: ['39.95', '79.90'].map((totalPrice) => ({
      eventId: event.id,
      userId: attendee.id,
      totalPrice,
    })),
  });
  bookingIds.push(...bookings.map(({ id }) => id));
  return { event, bookings };
}

function updateEvent(
  eventId: string,
  changes: object,
  token: string | null = adminToken,
) {
  const update = request(app).put(`/api/events/${eventId}`);
  if (token !== null) {
    update.set('Authorization', `Bearer ${token}`);
  }
  return update.send(changes);
}

async function expectBookingsIntact(
  eventId: string,
  bookings: readonly Booking[],
) {
  await expect(
    prisma.booking.findMany({ where: { eventId }, orderBy: { id: 'asc' } }),
  ).resolves.toEqual(bookings.toSorted((a, b) => a.id.localeCompare(b.id)));
}

async function expectEventAndBookingsIntact(
  event: Event,
  bookings: readonly Booking[],
) {
  await expect(
    prisma.event.findUnique({ where: { id: event.id } }),
  ).resolves.toEqual(event);
  await expectBookingsIntact(event.id, bookings);
}

it.each([
  { reason: 'a new code', changeCode: true },
  { reason: 'its own code', changeCode: false },
])(
  'updates a booked event with $reason and preserves its reservations and remaining seats',
  async ({ changeCode }) => {
    const { event, bookings } = await createBookedEvent();
    const changes = {
      code: changeCode ? newEventCode() : event.code,
      title: 'Updated concert',
      ticketPrice: '54.25',
    };

    const response = await updateEvent(event.id, changes);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      ...changes,
      id: event.id,
      startsAt: event.startsAt?.toISOString(),
      availableSeats: event.availableSeats,
    });
    await expect(
      prisma.event.findUnique({ where: { id: event.id } }),
    ).resolves.toEqual({
      ...event,
      ...changes,
      ticketPrice: new Prisma.Decimal(changes.ticketPrice),
    });
    await expectBookingsIntact(event.id, bookings);
  },
);

it('preserves the original booking total when an admin changes the ticket price', async () => {
  const event = await prisma.event.create({ data: eventFixture() });
  const bookingResponse = await request(app)
    .post(`/api/events/${event.id}/book`)
    .set('Authorization', `Bearer ${attendeeToken}`)
    .send({ quantity: 2 });

  expect(bookingResponse.status).toBe(201);
  const booking = await prisma.booking.findFirstOrThrow({
    where: { eventId: event.id, userId: attendee.id },
  });
  expect(booking.quantity).toBe(2);
  expect(booking.totalPrice.toFixed(2)).toBe('79.90');
  expect(bookingResponse.body).toMatchObject({
    booking: { id: booking.id, totalPrice: '79.90' },
  });

  const ticketPrice = '54.25';
  const updateResponse = await updateEvent(event.id, { ticketPrice });

  expect(updateResponse.status).toBe(200);
  expect(updateResponse.body).toMatchObject({ ticketPrice });
  await Promise.all([
    expect(
      prisma.event.findUnique({
        where: { id: event.id },
        select: { ticketPrice: true },
      }),
    ).resolves.toEqual({ ticketPrice: new Prisma.Decimal(ticketPrice) }),
    expectBookingsIntact(event.id, [booking]),
  ]);
});

it('returns 409 for a code used by another event and preserves both events and reservations', async () => {
  const { event, bookings } = await createBookedEvent();
  const otherEvent = await prisma.event.create({ data: eventFixture() });

  const response = await updateEvent(event.id, {
    code: otherEvent.code,
    title: 'Conflicting update',
    ticketPrice: '54.25',
  });

  expect(response.status).toBe(409);
  await expectEventAndBookingsIntact(event, bookings);
  await expect(
    prisma.event.findUnique({ where: { id: otherEvent.id } }),
  ).resolves.toEqual(otherEvent);
});

it('returns 404 for a nonexistent event and creates no event', async () => {
  const { id, code, title, venue, category, startsAt, ticketPrice } =
    eventFixture();

  const response = await updateEvent(id, {
    code,
    title,
    venue,
    category,
    startsAt,
    ticketPrice,
  });

  expect(response.status).toBe(404);
  expect(response.body).toEqual({ error: 'Event not found.' });
  await expect(
    prisma.event.findFirst({ where: { OR: [{ id }, { code }] } }),
  ).resolves.toBeNull();
});

it('returns 404 for a deleted event and preserves its reservations', async () => {
  const { event, bookings } = await createBookedEvent();
  const deleted = await prisma.event.update({
    where: { id: event.id },
    data: { deletedAt: new Date() },
  });

  const response = await updateEvent(event.id, {
    title: 'Updated deleted event',
  });

  expect(response.status).toBe(404);
  await expectEventAndBookingsIntact(deleted, bookings);
});

it('returns 400 for an invalid event ID', async () => {
  const response = await updateEvent('not-a-uuid', {
    title: 'Updated concert',
  });

  expect(response.status).toBe(400);
});

it('returns 400 for an empty update', async () => {
  const { event, bookings } = await createBookedEvent();

  const response = await updateEvent(event.id, {});

  expect(response.status).toBe(400);
  await expectEventAndBookingsIntact(event, bookings);
});

it.each([
  { actor: 'an unauthenticated request', status: 401 },
  { actor: 'an attendee who holds a reservation', status: 403 },
])(
  'rejects an update from $actor and preserves the event and reservations',
  async ({ status }) => {
    const { event, bookings } = await createBookedEvent();
    const token = status === 401 ? null : attendeeToken;

    const response = await updateEvent(
      event.id,
      { title: 'Unauthorized update' },
      token,
    );

    expect(response.status).toBe(status);
    await expectEventAndBookingsIntact(event, bookings);
  },
);

it.each([
  {
    reason: 'a negative available seat count',
    changes: { availableSeats: -1 },
  },
  {
    reason: 'a direct increase to available seats',
    changes: { availableSeats: 25 },
  },
  { reason: 'reservation data in the event update', changes: { bookings: [] } },
])(
  'rejects $reason and preserves the event and reservations',
  async ({ changes }) => {
    const { event, bookings } = await createBookedEvent();

    const response = await updateEvent(event.id, {
      title: 'Invalid update',
      ...changes,
    });

    expect(response.status).toBe(400);
    await expectEventAndBookingsIntact(event, bookings);
  },
);
