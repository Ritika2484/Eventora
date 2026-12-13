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
            { eventId: event.id },
            { userId: { in: accounts.map(({ id }) => id) } },
          ],
        },
      }),
      ...accounts.map(({ id, email, role }) =>
        prisma.user.upsert({
          where: { id },
          create: { id, email, role, passwordHash, createdAt },
          update: { email, role, passwordHash, createdAt },
        }),
      ),
      prisma.event.upsert({
        where: { id: event.id },
        create: event,
        update: event,
      }),
      prisma.booking.create({ data: booking }),
    ]);
    return {
      attendee: { email: attendee.email, password },
      administrator: { email: administrator.email, password },
      event,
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
