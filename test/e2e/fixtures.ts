import { randomBytes } from 'node:crypto';
import { test as base } from '@playwright/test';
import { PrismaPg } from '@prisma/adapter-pg';
import { hashPassword } from '../../src/auth/password.js';
import { PrismaClient } from '../../src/generated/prisma/client.js';
import { getE2eDatabaseUrl } from './database-url.js';

const attendee = {
  id: 'a148292a-d290-4c3e-a2ea-b4662c2db511',
  email: 'attendee@eventora-e2e.example.test',
  role: 'USER',
} as const;
const administrator = {
  id: 'f0f37bce-f395-4a96-8d3b-8fc87b9c0d7c',
  email: 'admin@eventora-e2e.example.test',
  role: 'ADMIN',
} as const;
const accounts = [attendee, administrator];
const registrantEmail = 'new-attendee@eventora-e2e.example.test';
const createdAt = new Date('2026-01-01T12:00:00.000Z');
const event = {
  id: 'e86a6e8c-3a98-4719-aa3f-ed6c38307da4',
  code: 'E2E-RIVER-JAZZ',
  title: 'Riverside Jazz Night',
  venue: 'Riverside Hall',
  category: 'Music',
  startsAt: new Date('2099-06-15T19:00:00.000Z'),
  availableSeats: 8,
  ticketPrice: '25.00',
  createdAt,
  deletedAt: null,
};
const workshop = {
  ...event,
  id: '37dca23a-7bec-4592-8545-891490173a6c',
  code: 'E2E-POTTERY',
  title: 'Pottery Workshop',
  category: 'Workshops',
  startsAt: new Date('2099-06-14T19:00:00.000Z'),
};
const otherVenue = {
  ...event,
  id: '103a41ab-7c53-4154-8995-3855823d23cb',
  code: 'E2E-DOWNTOWN',
  title: 'Downtown Jazz Concert',
  venue: 'Downtown Studio',
  startsAt: new Date('2099-06-15T12:00:00.000Z'),
};
const premium = {
  ...event,
  id: '48d25ac2-cfb4-4dc0-a332-2978a558c8c8',
  code: 'E2E-PREMIUM',
  title: 'Premium Jazz Concert',
  startsAt: new Date('2099-06-15T20:00:00.000Z'),
  ticketPrice: '45.00',
};
const late = {
  ...event,
  id: '8c68038c-a5e4-4f21-8c42-b52379d2d172',
  code: 'E2E-LATER',
  title: 'Late Jazz Concert',
  startsAt: new Date('2099-06-18T19:00:00.000Z'),
};
const past = {
  ...event,
  id: '9c76a892-3d45-4628-841a-9225bf16a270',
  code: 'E2E-PAST',
  title: 'Past Jazz Concert',
  startsAt: new Date('2026-06-15T19:00:00.000Z'),
};
const deleted = {
  ...event,
  id: '4cb8a919-9c82-4470-aec4-6cfc3b5ca76b',
  code: 'E2E-DELETED',
  title: 'Deleted Jazz Concert',
  deletedAt: createdAt,
};
const upcomingEvents = [workshop, otherVenue, event, premium, late];
const events = [event, premium, past, deleted, workshop, late, otherVenue];
const eventIds = events.map(({ id }) => id);
const booking = {
  id: 'e56cc9fe-9b82-424d-9fd3-06fae12ab109',
  eventId: event.id,
  userId: attendee.id,
  quantity: 2,
  totalPrice: '50.00',
  createdAt,
};

async function resetFixtures() {
  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString: getE2eDatabaseUrl() }),
  });
  const password = randomBytes(24).toString('base64url');
  try {
    const passwordHash = await hashPassword(password);
    await prisma.$transaction([
      prisma.booking.deleteMany({
        where: {
          OR: [
            { eventId: { in: eventIds } },
            { userId: { in: accounts.map(({ id }) => id) } },
            { user: { email: registrantEmail } },
          ],
        },
      }),
      prisma.user.deleteMany({ where: { email: registrantEmail } }),
      ...accounts.map(({ id, email, role }) =>
        prisma.user.upsert({
          where: { id },
          create: { id, email, role, passwordHash, createdAt },
          update: { email, role, passwordHash, createdAt },
        }),
      ),
      ...events.map((fixtureEvent) =>
        prisma.event.upsert({
          where: { id: fixtureEvent.id },
          create: fixtureEvent,
          update: fixtureEvent,
        }),
      ),
      prisma.booking.create({ data: booking }),
    ]);
    return {
      attendee: { email: attendee.email, password },
      administrator: { email: administrator.email, password },
      registrant: { email: registrantEmail, password },
      event,
      eventIds,
      upcomingEvents,
      booking,
    };
  } finally {
    await prisma.$disconnect();
  }
}

export const test = base.extend<{
  fixtures: Awaited<ReturnType<typeof resetFixtures>>;
}>({
  fixtures: [
    // eslint-disable-next-line no-empty-pattern -- Playwright requires destructured fixture dependencies.
    async ({}, use) => {
      await use(await resetFixtures());
    },
    { auto: true },
  ],
});
