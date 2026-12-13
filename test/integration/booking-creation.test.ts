import { randomBytes, randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import app from '../../src/app.js';
import { signAccessToken } from '../../src/auth/jwt.js';
import {
  cancelBooking as cancelBookingInDatabase,
  reserveTickets,
} from '../../src/bookings/booking.service.js';
import { getPrisma } from '../../src/db.js';
import { Prisma } from '../../src/generated/prisma/client.js';

const prisma = getPrisma();
const userId = randomUUID();
const otherUserId = randomUUID();
const eventIds: string[] = [];
const bookingTime = new Date('2030-06-15T12:00:00.000Z');
let token: string;
let otherToken: string;

beforeAll(async () => {
  vi.setSystemTime(bookingTime);
  vi.stubEnv('JWT_SECRET', randomBytes(32).toString('base64url'));
  await prisma.user.createMany({
    data: [userId, otherUserId].map((id) => ({
      id,
      email: `booking-${id}@example.test`,
    })),
  });
  [token, otherToken] = await Promise.all([
    signAccessToken(userId),
    signAccessToken(otherUserId),
  ]);
});

afterAll(async () => {
  try {
    await prisma.$transaction([
      prisma.booking.deleteMany({ where: { eventId: { in: eventIds } } }),
      prisma.event.deleteMany({ where: { id: { in: eventIds } } }),
      prisma.user.deleteMany({ where: { id: { in: [userId, otherUserId] } } }),
    ]);
  } finally {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    await prisma.$disconnect();
  }
});

async function createTestEvent(
  overrides: {
    availableSeats?: number;
    ticketPrice?: string;
    startsAt?: Date | null;
    deletedAt?: Date;
  } = {},
) {
  const eventId = randomUUID();
  eventIds.push(eventId);
  await prisma.event.create({
    data: {
      id: eventId,
      code: eventId.replaceAll('-', '').slice(0, 12).toUpperCase(),
      title: 'Booking test concert',
      startsAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      availableSeats: 10,
      ticketPrice: '19.95',
      ...overrides,
    },
  });
  return eventId;
}

function bookTickets(eventId: string, quantity: number, accessToken = token) {
  return request(app)
    .post(`/api/events/${eventId}/book`)
    .set('Authorization', `Bearer ${accessToken}`)
    .send({ quantity });
}

function cancelBooking(bookingId: string, accessToken = token) {
  return request(app)
    .post(`/api/bookings/${bookingId}/cancel`)
    .set('Authorization', `Bearer ${accessToken}`);
}

async function readBookingState(eventId: string) {
  const [event, bookings] = await Promise.all([
    prisma.event.findUniqueOrThrow({
      where: { id: eventId },
      select: { availableSeats: true },
    }),
    prisma.booking.findMany({ where: { eventId } }),
  ]);
  return { ...event, bookings };
}

async function sendRequestsWithRowLock(
  lockQuery: Prisma.Sql,
  startRequests: () => [request.Test, request.Test],
  checkLockOrder?: Prisma.Sql,
) {
  let attempts: Promise<PromiseSettledResult<request.Response>[]> =
    Promise.resolve([]);

  try {
    await prisma.$transaction(
      async (transaction) => {
        const [{ pid }] =
          await transaction.$queryRaw<[{ pid: number }]>(lockQuery);
        attempts = Promise.allSettled(startRequests());

        // The second request may wait behind the first rather than the lock holder.
        await expect
          .poll(
            async () => {
              const [{ count }] = await prisma.$queryRaw<[{ count: number }]>`
                WITH RECURSIVE blocked(pid) AS (
                  SELECT ${pid}::integer
                  UNION
                  SELECT activity.pid FROM pg_stat_activity AS activity
                  JOIN blocked ON blocked.pid = ANY(pg_blocking_pids(activity.pid))
                  WHERE activity.datname = current_database()
                )
                SELECT (count(*) - 1)::integer AS count FROM blocked
              `;
              return count;
            },
            { timeout: 5_000 },
          )
          .toBe(2);

        if (checkLockOrder) {
          await transaction.$queryRaw(checkLockOrder);
        }
      },
      { timeout: 10_000 },
    );
  } finally {
    await attempts;
  }

  return (await attempts).map((attempt) => {
    if (attempt.status === 'rejected') {
      throw new Error('Concurrent booking request failed.', {
        cause: attempt.reason,
      });
    }
    return attempt.value;
  });
}

it.each(['event', 'booking'])(
  'books two tickets through the %s route, leaves eight seats, and stores the exact total',
  async (route) => {
    const eventId = await createTestEvent();
    const response =
      route === 'event'
        ? await bookTickets(eventId, 2)
        : await request(app)
            .post('/api/bookings')
            .set('Authorization', `Bearer ${token}`)
            .send({ eventId, quantity: 2 });

    expect(response.status).toBe(201);
    const { availableSeats, bookings } = await readBookingState(eventId);
    expect(availableSeats).toBe(8);
    expect(bookings).toHaveLength(1);
    expect(bookings[0]).toMatchObject({ eventId, userId, quantity: 2 });
    expect(bookings[0].totalPrice.toFixed(2)).toBe('39.90');
    expect(response.body).toEqual({
      booking: {
        id: bookings[0].id,
        eventId,
        userId,
        quantity: 2,
        totalPrice: '39.90',
        createdAt: bookings[0].createdAt.toISOString(),
      },
      availableSeats: 8,
    });
  },
);

it.each(['sequential', 'concurrent'] as const)(
  'creates one booking for identical %s requests with the same idempotency key',
  async (timing) => {
    const eventId = await createTestEvent({ availableSeats: 10 });
    const key = randomUUID();
    const firstRequest = bookTickets(eventId, 2).set('Idempotency-Key', key);
    const repeatRequest = bookTickets(eventId, 2).set('Idempotency-Key', key);

    const [first, repeated] =
      timing === 'concurrent'
        ? await Promise.all([firstRequest, repeatRequest])
        : [await firstRequest, await repeatRequest];

    expect([200, 201]).toContain(first.status);
    expect([200, 201]).toContain(repeated.status);
    expect([first.status, repeated.status]).toContain(201);

    const { availableSeats, bookings } = await readBookingState(eventId);
    expect.soft(availableSeats).toBe(8);
    expect.soft(bookings).toHaveLength(1);
    expect.soft(repeated.body).toEqual(first.body);
    const { booking } = first.body as { booking: { id: string } };
    expect(bookings.map(({ id }) => id)).toContain(booking.id);
  },
);

it.each(['quantity', 'event'] as const)(
  'rejects the same idempotency key with a different %s without changing bookings or inventory',
  async (changedField) => {
    const eventId = await createTestEvent({ availableSeats: 10 });
    const changedEventId =
      changedField === 'event'
        ? await createTestEvent({ availableSeats: 10 })
        : eventId;
    const changedQuantity = changedField === 'quantity' ? 3 : 2;
    const key = randomUUID();

    const first = await bookTickets(eventId, 2).set('Idempotency-Key', key);
    expect(first.status).toBe(201);
    const before = await readBookingState(eventId);
    expect(before.availableSeats).toBe(8);
    expect(before.bookings).toHaveLength(1);

    const conflicting = await bookTickets(changedEventId, changedQuantity).set(
      'Idempotency-Key',
      key,
    );

    expect.soft(conflicting.status).toBe(409);
    expect.soft(await readBookingState(eventId)).toEqual(before);
    if (changedEventId !== eventId) {
      expect.soft(await readBookingState(changedEventId)).toEqual({
        availableSeats: 10,
        bookings: [],
      });
    }
  },
);

it('scopes a key to its user and replays the original receipt across both booking routes', async () => {
  const eventId = await createTestEvent();
  const key = `reserve-${randomUUID()}`;

  const original = await bookTickets(eventId, 2).set('Idempotency-Key', key);
  const other = await bookTickets(eventId, 2, otherToken).set(
    'Idempotency-Key',
    key,
  );
  const replay = await request(app)
    .post('/api/bookings')
    .set('Authorization', `Bearer ${token}`)
    .set('Idempotency-Key', key)
    .send({ eventId: eventId.toUpperCase(), quantity: 2 });

  expect(original.status).toBe(201);
  expect(original.body).toMatchObject({
    availableSeats: 8,
    booking: { userId },
  });
  expect(other.status).toBe(201);
  expect(other.body).toMatchObject({
    availableSeats: 6,
    booking: { userId: otherUserId },
  });
  expect(replay.status).toBe(201);
  expect(replay.body).toEqual(original.body);
  const { availableSeats, bookings } = await readBookingState(eventId);
  expect(availableSeats).toBe(6);
  expect(bookings).toHaveLength(2);
});

it('rolls back seats and the booking when the idempotency record cannot be stored', async () => {
  const eventId = await createTestEvent();
  const key = randomUUID();
  const constraint = Prisma.raw(
    `"test_idempotency_${key.replaceAll('-', '')}"`,
  );
  const fixtureKey = Prisma.raw(`'${key}'`);
  const where = { userId_key: { userId, key } };

  await prisma.$executeRaw`
    ALTER TABLE "booking_idempotency" ADD CONSTRAINT ${constraint}
    CHECK ("key" <> ${fixtureKey}) NOT VALID
  `;
  try {
    const failed = await bookTickets(eventId, 2).set('Idempotency-Key', key);

    expect(failed.status).toBe(500);
    expect(failed.body).toEqual({ error: 'Booking request failed.' });
    expect(await readBookingState(eventId)).toEqual({
      availableSeats: 10,
      bookings: [],
    });
    await expect(
      prisma.bookingIdempotency.findUnique({ where }),
    ).resolves.toBeNull();
  } finally {
    await prisma.$executeRaw`ALTER TABLE "booking_idempotency" DROP CONSTRAINT ${constraint}`;
  }

  const retry = await bookTickets(eventId, 2).set('Idempotency-Key', key);
  expect(retry.status).toBe(201);
  const { availableSeats, bookings } = await readBookingState(eventId);
  expect(availableSeats).toBe(8);
  expect(bookings).toHaveLength(1);
  await expect(
    prisma.bookingIdempotency.findUnique({ where }),
  ).resolves.toMatchObject({
    bookingId: bookings[0].id,
    availableSeats: 8,
  });
});

it.each([
  {
    scenario: 'for more tickets than are available',
    availableSeats: 4,
    quantity: 5,
  },
  { scenario: 'for a sold-out event', availableSeats: 0, quantity: 1 },
])(
  'rejects a booking $scenario without changing inventory or storing a booking',
  async ({ availableSeats, quantity }) => {
    const eventId = await createTestEvent({ availableSeats });

    const response = await bookTickets(eventId, quantity);

    expect(response.status).toBe(409);
    expect(response.body).toEqual({ error: 'Not enough seats available.' });
    expect(await readBookingState(eventId)).toEqual({
      availableSeats,
      bookings: [],
    });
  },
);

it('books exactly the remaining seats and leaves zero availability', async () => {
  const quantity = 4;
  const eventId = await createTestEvent({ availableSeats: quantity });

  const response = await bookTickets(eventId, quantity);

  expect(response.status).toBe(201);
  const { availableSeats, bookings } = await readBookingState(eventId);
  expect(availableSeats).toBe(0);
  expect(bookings).toHaveLength(1);
  expect(bookings[0]).toMatchObject({ eventId, userId, quantity });
  expect(bookings[0].totalPrice.toFixed(2)).toBe('79.80');
  expect(response.body).toMatchObject({
    availableSeats: 0,
    booking: {
      id: bookings[0].id,
      eventId,
      userId,
      quantity,
      totalPrice: '79.80',
    },
  });
});

it('cancels a confirmed booking before the event starts and restores exactly its reserved seats', async () => {
  const eventId = await createTestEvent({ availableSeats: 10 });
  const reservedQuantity = 3;

  expect((await bookTickets(eventId, reservedQuantity)).status).toBe(201);
  expect((await bookTickets(eventId, 2, otherToken)).status).toBe(201);

  const before = await readBookingState(eventId);
  expect(before.availableSeats).toBe(5);
  const booking = before.bookings.find((record) => record.userId === userId);
  if (!booking) {
    throw new Error('Expected a booking for the signed-in user.');
  }
  expect(booking).toMatchObject({
    status: 'CONFIRMED',
    quantity: reservedQuantity,
  });

  const otherUserResponse = await cancelBooking(booking.id, otherToken);
  const missingBookingResponse = await cancelBooking(randomUUID(), otherToken);
  expect(otherUserResponse.status).toBe(404);
  expect(missingBookingResponse.status).toBe(404);
  expect(otherUserResponse.body).toEqual({ error: 'Booking not found.' });
  expect(missingBookingResponse.body).toEqual(otherUserResponse.body);
  await expect(readBookingState(eventId)).resolves.toEqual(before);

  const response = await cancelBooking(booking.id);

  expect(response.status).toBe(200);
  expect(response.body).toEqual({
    booking: {
      id: booking.id,
      eventId: booking.eventId,
      userId: booking.userId,
      quantity: reservedQuantity,
      status: 'CANCELLED',
      totalPrice: booking.totalPrice.toFixed(2),
      createdAt: booking.createdAt.toISOString(),
    },
    availableSeats: before.availableSeats + reservedQuantity,
  });
  const after = await readBookingState(eventId);
  expect(after.availableSeats).toBe(before.availableSeats + reservedQuantity);
  expect(after.bookings).toHaveLength(2);
  expect(
    after.bookings.find((record) => record.id === booking.id),
  ).toMatchObject({
    status: 'CANCELLED',
    quantity: reservedQuantity,
  });
  expect(
    after.bookings.find((record) => record.userId === otherUserId),
  ).toMatchObject({
    status: 'CONFIRMED',
    quantity: 2,
  });
});

it('restores seats only once when two requests cancel the same booking', async () => {
  const eventId = await createTestEvent();
  const reservedQuantity = 3;
  expect((await bookTickets(eventId, reservedQuantity)).status).toBe(201);
  const before = await readBookingState(eventId);
  const [booking] = before.bookings;
  expect(before.availableSeats).toBe(7);
  expect(booking).toMatchObject({
    status: 'CONFIRMED',
    quantity: reservedQuantity,
  });

  const responses = await sendRequestsWithRowLock(
    Prisma.sql`
      SELECT pg_backend_pid() AS pid FROM "events"
      WHERE "id" = ${eventId}::uuid FOR UPDATE
    `,
    () => [cancelBooking(booking.id), cancelBooking(booking.id)],
    Prisma.sql`
      SELECT "id" FROM "bookings"
      WHERE "id" = ${booking.id}::uuid FOR NO KEY UPDATE NOWAIT
    `,
  );

  const [success, conflict] = responses.toSorted((a, b) => a.status - b.status);
  const expectedSeats = before.availableSeats + reservedQuantity;
  expect(success.status).toBe(200);
  expect(success.body).toMatchObject({
    availableSeats: expectedSeats,
    booking: {
      id: booking.id,
      status: 'CANCELLED',
      quantity: reservedQuantity,
    },
  });
  expect(conflict.status).toBe(409);
  expect(conflict.body).toEqual({
    error: 'Booking has already been cancelled.',
  });
  expect(await readBookingState(eventId)).toMatchObject({
    availableSeats: expectedSeats,
    bookings: [
      { id: booking.id, status: 'CANCELLED', quantity: reservedQuantity },
    ],
  });
}, 15_000);

it('rejects cancellation at the event start time before writing the booking or inventory', async () => {
  const eventId = await createTestEvent();
  expect((await bookTickets(eventId, 3)).status).toBe(201);
  await prisma.event.update({
    where: { id: eventId },
    data: { startsAt: bookingTime },
  });
  const before = await readBookingState(eventId);
  const bookingId = before.bookings[0].id;
  const triggerName = Prisma.raw(
    `"test_cancel_guard_${eventId.replaceAll('-', '')}"`,
  );
  const fixtureEventId = Prisma.raw(`'${eventId}'::uuid`);
  const fixtureBookingId = Prisma.raw(`'${bookingId}'::uuid`);

  await prisma.$executeRaw`
    CREATE FUNCTION ${triggerName}() RETURNS trigger
    LANGUAGE plpgsql AS $$
    BEGIN
      RAISE EXCEPTION 'Cancellation attempted a write at the event start time';
    END;
    $$
  `;

  try {
    // Trigger DDL locks its table, so install each guard in its own transaction.
    await prisma.$executeRaw`
      CREATE TRIGGER ${triggerName} BEFORE UPDATE OF "available_seats" ON "events"
      FOR EACH ROW WHEN (OLD."id" = ${fixtureEventId})
      EXECUTE FUNCTION ${triggerName}()
    `;
    await prisma.$executeRaw`
      CREATE TRIGGER ${triggerName} BEFORE UPDATE OF "status" ON "bookings"
      FOR EACH ROW WHEN (OLD."id" = ${fixtureBookingId})
      EXECUTE FUNCTION ${triggerName}()
    `;

    const response = await cancelBooking(bookingId);

    expect(response.status).toBe(409);
    expect(response.body).toEqual({ error: 'Event has already started.' });
    await expect(readBookingState(eventId)).resolves.toEqual(before);
  } finally {
    await prisma.$executeRaw`DROP TRIGGER IF EXISTS ${triggerName} ON "events"`;
    await prisma.$executeRaw`DROP TRIGGER IF EXISTS ${triggerName} ON "bookings"`;
    await prisma.$executeRaw`DROP FUNCTION ${triggerName}()`;
  }
});

it('rolls back the booking status and inventory when seat restoration fails', async () => {
  const eventId = await createTestEvent();
  expect((await bookTickets(eventId, 3)).status).toBe(201);
  const before = await readBookingState(eventId);
  expect(before).toMatchObject({
    availableSeats: 7,
    bookings: [{ status: 'CONFIRMED', quantity: 3 }],
  });
  const [booking] = before.bookings;
  const triggerName = Prisma.raw(
    `"test_restore_failure_${eventId.replaceAll('-', '')}"`,
  );
  const fixtureEventId = Prisma.raw(`'${eventId}'::uuid`);
  const fixtureBookingId = Prisma.raw(`'${booking.id}'::uuid`);

  await prisma.$transaction([
    prisma.$executeRaw`
      CREATE FUNCTION ${triggerName}() RETURNS trigger
      LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
      BEGIN
        RAISE EXCEPTION 'Forced seat restoration failure from % to % with booking status %',
          OLD."available_seats", NEW."available_seats",
          (SELECT "status" FROM "bookings" WHERE "id" = ${fixtureBookingId});
      END;
      $$
    `,
    prisma.$executeRaw`
      CREATE TRIGGER ${triggerName} AFTER UPDATE OF "available_seats" ON "events"
      FOR EACH ROW WHEN (NEW."id" = ${fixtureEventId})
      EXECUTE FUNCTION ${triggerName}()
    `,
  ]);

  try {
    await expect(cancelBookingInDatabase(booking.id, userId)).rejects.toThrow(
      'Forced seat restoration failure from 7 to 10 with booking status CANCELLED',
    );
    await expect(readBookingState(eventId)).resolves.toEqual(before);
  } finally {
    await prisma.$transaction([
      prisma.$executeRaw`DROP TRIGGER ${triggerName} ON "events"`,
      prisma.$executeRaw`DROP FUNCTION ${triggerName}()`,
    ]);
  }
});

it('preserves legacy bookings with an unknown ticket quantity', async () => {
  const eventId = await createTestEvent({ availableSeats: 7 });
  const booking = await prisma.booking.create({ data: { eventId, userId } });
  const before = await readBookingState(eventId);

  const response = await cancelBooking(booking.id);

  expect(response.status).toBe(409);
  expect(response.body).toEqual({
    error: 'Booking has no recorded ticket quantity.',
  });
  await expect(readBookingState(eventId)).resolves.toEqual(before);
});

it('prevents two concurrent bookings from reserving more seats than are available', async () => {
  const eventId = await createTestEvent();

  const responses = await Promise.all([
    bookTickets(eventId, 6),
    bookTickets(eventId, 6),
  ]);

  expect(responses.map((response) => response.status).sort()).toEqual([
    201, 409,
  ]);
  expect(
    responses.find((response) => response.status === 201)?.body,
  ).toMatchObject({
    availableSeats: 4,
  });
  const { availableSeats, bookings } = await readBookingState(eventId);
  expect(availableSeats).toBe(4);
  expect(bookings).toHaveLength(1);
  expect(bookings[0]).toMatchObject({ eventId, userId, quantity: 6 });
});

it('lets only one of two users reserve the last two seats under contention', async () => {
  const eventId = await createTestEvent({ availableSeats: 2 });
  const [first, second] = await sendRequestsWithRowLock(
    Prisma.sql`
      SELECT pg_backend_pid() AS pid FROM "events"
      WHERE "id" = ${eventId}::uuid FOR UPDATE
    `,
    () => [bookTickets(eventId, 2), bookTickets(eventId, 2, otherToken)],
  );
  const [winner, loser] = [first, second].sort((a, b) => a.status - b.status);
  const winnerId = winner === first ? userId : otherUserId;
  expect(winner.status).toBe(201);
  expect(loser.status).toBe(409);
  expect(loser.body).toEqual({ error: 'Not enough seats available.' });

  const { availableSeats, bookings } = await readBookingState(eventId);
  expect(availableSeats).toBe(0);
  expect(bookings).toHaveLength(1);
  expect(bookings[0]).toMatchObject({ eventId, userId: winnerId, quantity: 2 });
  expect(winner.body).toMatchObject({
    availableSeats: 0,
    booking: { id: bookings[0].id, eventId, userId: winnerId, quantity: 2 },
  });
}, 15_000);

it('restores seats when PostgreSQL rejects a booking for a missing user', async () => {
  const eventId = await createTestEvent();
  const missingUserToken = await signAccessToken(randomUUID());

  const response = await bookTickets(eventId, 2, missingUserToken);

  expect(response.status).toBe(401);
  expect(await readBookingState(eventId)).toEqual({
    availableSeats: 10,
    bookings: [],
  });
});

it('rolls back the inventory update when a booking insert fails', async () => {
  const eventId = await createTestEvent({ availableSeats: 10 });
  const triggerName = Prisma.raw(
    `"test_booking_rollback_${eventId.replaceAll('-', '')}"`,
  );
  const fixtureEventId = Prisma.raw(`'${eventId}'::uuid`);

  await prisma.$transaction([
    prisma.$executeRaw`
      CREATE FUNCTION ${triggerName}() RETURNS trigger
      LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
      BEGIN
        RAISE EXCEPTION 'Forced booking insert failure with % seats remaining',
          (SELECT "available_seats" FROM "events" WHERE "id" = NEW."event_id");
      END;
      $$
    `,
    prisma.$executeRaw`
      CREATE TRIGGER ${triggerName} AFTER INSERT ON "bookings"
      FOR EACH ROW WHEN (NEW."event_id" = ${fixtureEventId})
      EXECUTE FUNCTION ${triggerName}()
    `,
  ]);

  try {
    await expect(reserveTickets(eventId, userId, 2)).rejects.toThrow(
      'Forced booking insert failure with 8 seats remaining',
    );
    expect(await readBookingState(eventId)).toEqual({
      availableSeats: 10,
      bookings: [],
    });
  } finally {
    await prisma.$transaction([
      prisma.$executeRaw`DROP TRIGGER ${triggerName} ON "bookings"`,
      prisma.$executeRaw`DROP FUNCTION ${triggerName}()`,
    ]);
  }
});

it.each([
  { scenario: 'in the past', startsAt: new Date(bookingTime.getTime() - 1) },
  { scenario: 'at the current time', startsAt: bookingTime },
])(
  'rejects a booking for an event starting $scenario',
  async ({ startsAt }) => {
    const eventId = await createTestEvent({ startsAt });

    const response = await bookTickets(eventId, 2);

    expect(response.status).toBe(409);
    expect(response.body).toEqual({ error: 'Event has already started.' });
    expect(await readBookingState(eventId)).toEqual({
      availableSeats: 10,
      bookings: [],
    });
  },
);

it('rejects a booking for an event without a scheduled start', async () => {
  const eventId = await createTestEvent({ startsAt: null });

  const response = await bookTickets(eventId, 2);

  expect(response.status).toBe(409);
  expect(response.body).toEqual({ error: 'Event is unavailable for booking.' });
  expect(await readBookingState(eventId)).toEqual({
    availableSeats: 10,
    bookings: [],
  });
});

it('rejects a booking for a deleted event that has yet to start', async () => {
  const eventId = await createTestEvent({ deletedAt: bookingTime });

  const response = await bookTickets(eventId, 2);

  expect(response.status).toBe(404);
  expect(response.body).toEqual({ error: 'Event not found.' });
  expect(await readBookingState(eventId)).toEqual({
    availableSeats: 10,
    bookings: [],
  });
});

it('rejects a booking for a nonexistent event', async () => {
  const eventId = randomUUID();
  eventIds.push(eventId);

  const response = await bookTickets(eventId, 2);

  expect(response.status).toBe(404);
  expect(response.body).toEqual({ error: 'Event not found.' });
  expect(await prisma.booking.count({ where: { eventId } })).toBe(0);
});

it('restores seats when the total exceeds the database price range', async () => {
  const eventId = await createTestEvent({ ticketPrice: '9999999999.99' });

  const response = await bookTickets(eventId, 2);

  expect(response.status).toBe(409);
  expect(await readBookingState(eventId)).toEqual({
    availableSeats: 10,
    bookings: [],
  });
});
