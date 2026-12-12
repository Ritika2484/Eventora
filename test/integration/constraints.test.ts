import { randomUUID } from 'node:crypto';
import { afterAll, expect, it } from 'vitest';
import { getPrisma } from '../../src/db.js';
import type { Prisma } from '../../src/generated/prisma/client.js';

const prisma = getPrisma();

afterAll(() => prisma.$disconnect());

function postgresError(originalCode: string) {
  return {
    code: 'P2010',
    meta: { driverAdapterError: { cause: { originalCode } } },
  };
}

async function withRolledBackFixtures(
  run: (db: Prisma.TransactionClient) => Promise<void>,
) {
  const rollback = new Error('Roll back test fixtures');

  try {
    await prisma.$transaction(async (db) => {
      await run(db);
      throw rollback;
    });
  } catch (error) {
    if (error !== rollback) {
      throw error;
    }
  }
}

function newEmail() {
  return `${randomUUID()}@example.test`;
}

function newEventCode() {
  return randomUUID().slice(0, 8).toUpperCase();
}

async function insertUser(db: Prisma.TransactionClient, email = newEmail()) {
  const id = randomUUID();
  await db.$executeRaw`INSERT INTO users (id, email) VALUES (${id}::uuid, ${email})`;
  return id;
}

async function insertEvent(
  db: Prisma.TransactionClient,
  { code = newEventCode(), availableSeats = 1 } = {},
) {
  const id = randomUUID();
  await db.$executeRaw`
    INSERT INTO events (id, code, available_seats)
    VALUES (${id}::uuid, ${code}, ${availableSeats})
  `;
  return id;
}

function insertBooking(
  db: Prisma.TransactionClient,
  userId: string,
  eventId: string,
) {
  return db.$executeRaw`
    INSERT INTO bookings (id, user_id, event_id)
    VALUES (${randomUUID()}::uuid, ${userId}::uuid, ${eventId}::uuid)
  `;
}

it('rejects a duplicate user email', async () => {
  await withRolledBackFixtures(async (db) => {
    const email = newEmail();
    await insertUser(db, email);

    await expect(insertUser(db, email)).rejects.toMatchObject(
      postgresError('23505'),
    );
  });
});

it('rejects a duplicate event code', async () => {
  await withRolledBackFixtures(async (db) => {
    const code = newEventCode();
    await insertEvent(db, { code });

    await expect(insertEvent(db, { code })).rejects.toMatchObject(
      postgresError('23505'),
    );
  });
});

it('allows an event with zero available seats', async () => {
  await withRolledBackFixtures(async (db) => {
    await insertEvent(db, { availableSeats: 0 });
  });
});

it('rejects an event with negative available seats', async () => {
  await withRolledBackFixtures(async (db) => {
    await expect(insertEvent(db, { availableSeats: -1 })).rejects.toMatchObject(
      postgresError('23514'),
    );
  });
});

it('allows a booking for an existing user and event', async () => {
  await withRolledBackFixtures(async (db) => {
    const userId = await insertUser(db);
    const eventId = await insertEvent(db);

    const count = await insertBooking(db, userId, eventId);

    expect(count).toBe(1);
  });
});

it('rejects a new booking for a soft-deleted event', async () => {
  await withRolledBackFixtures(async (db) => {
    const userId = await insertUser(db);
    const eventId = await insertEvent(db);
    await db.$executeRaw`
      UPDATE events SET deleted_at = CURRENT_TIMESTAMP
      WHERE id = ${eventId}::uuid
    `;

    await expect(insertBooking(db, userId, eventId)).rejects.toMatchObject(
      postgresError('23514'),
    );
  });
});

it('rejects moving an existing booking to a soft-deleted event', async () => {
  await withRolledBackFixtures(async (db) => {
    const userId = await insertUser(db);
    const eventId = await insertEvent(db);
    const deletedEventId = await insertEvent(db);
    await insertBooking(db, userId, eventId);
    await db.$executeRaw`
      UPDATE events SET deleted_at = CURRENT_TIMESTAMP
      WHERE id = ${deletedEventId}::uuid
    `;

    await expect(db.$executeRaw`
      UPDATE bookings SET event_id = ${deletedEventId}::uuid
      WHERE event_id = ${eventId}::uuid
    `).rejects.toMatchObject(postgresError('23514'));
  });
});

it('rejects a booking for a missing user', async () => {
  await withRolledBackFixtures(async (db) => {
    const eventId = await insertEvent(db);

    await expect(
      insertBooking(db, randomUUID(), eventId),
    ).rejects.toMatchObject(postgresError('23503'));
  });
});

it('rejects a booking for a missing event', async () => {
  await withRolledBackFixtures(async (db) => {
    const userId = await insertUser(db);

    await expect(insertBooking(db, userId, randomUUID())).rejects.toMatchObject(
      postgresError('23503'),
    );
  });
});
