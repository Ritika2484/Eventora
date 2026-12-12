import { randomBytes, scryptSync } from 'node:crypto';
import { getPrisma } from './db.js';
import { Prisma, UserRole } from './generated/prisma/client.js';

const sampleEvents = [
  {
    id: '5fa2a4bb-1c55-4873-8819-4a0f2a23f8c5',
    code: 'SEED-JAZZ',
    title: 'Riverside Jazz Night',
    daysAhead: 7,
    availableSeats: 120,
    ticketPrice: '24.00',
  },
  {
    id: 'bbfd05d5-d7c3-4d44-8995-a75ed1cf8650',
    code: 'SEED-CERAMICS',
    title: 'Hands-on Ceramics Workshop',
    daysAhead: 14,
    availableSeats: 24,
    ticketPrice: '38.50',
  },
  {
    id: 'd3d3f1fb-6cf9-48b1-ad81-9927d5cbb92d',
    code: 'SEED-FOOD-MARKET',
    title: 'Evening Food Market',
    daysAhead: 21,
    availableSeats: 200,
    ticketPrice: '12.75',
  },
];

function requiredEnv(name: string): string {
  const value = process.env[name];
  if (!value?.trim()) {
    throw new Error(`Set ${name} before seeding the database.`);
  }
  return value;
}

function hashPassword(password: string): string {
  const logCost = 15;
  const blockSize = 8;
  const parallelism = 3;
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, 64, {
    N: 2 ** logCost,
    r: blockSize,
    p: parallelism,
    maxmem: 64 * 1024 * 1024,
  });

  const encodedSalt = salt.toString('base64').replace(/=+$/, '');
  const encodedHash = hash.toString('base64').replace(/=+$/, '');
  return `$scrypt$ln=${logCost},r=${blockSize},p=${parallelism}$${encodedSalt}$${encodedHash}`;
}

async function seed(): Promise<void> {
  const userEmail = requiredEnv('SEED_USER_EMAIL').trim().toLowerCase();
  const adminEmail = requiredEnv('SEED_ADMIN_EMAIL').trim().toLowerCase();
  const userPassword = requiredEnv('SEED_USER_PASSWORD');
  const adminPassword = requiredEnv('SEED_ADMIN_PASSWORD');
  if (userEmail === adminEmail) {
    throw new Error('Use distinct email addresses for the seed accounts.');
  }

  const accounts = [
    {
      id: 'bf653f61-41e0-47ad-ae85-e9dd6fe994c5',
      email: userEmail,
      role: UserRole.USER,
      passwordHash: hashPassword(userPassword),
    },
    {
      id: '4736a0f1-84b4-4ebf-9260-9348f8861f5a',
      email: adminEmail,
      role: UserRole.ADMIN,
      passwordHash: hashPassword(adminPassword),
    },
  ];

  const now = new Date();
  const prisma = getPrisma();
  try {
    await prisma.$transaction(async (db) => {
      for (const { id, ...account } of accounts) {
        await db.user.upsert({
          where: { id },
          create: { id, ...account },
          update: account,
        });
      }

      for (const { daysAhead, ...event } of sampleEvents) {
        const startsAt = new Date(now);
        startsAt.setUTCDate(startsAt.getUTCDate() + daysAhead);
        startsAt.setUTCHours(18, 0, 0, 0);

        await db.event.upsert({
          where: { id: event.id },
          create: { ...event, startsAt },
          update: {},
        });
        await db.event.updateMany({
          where: {
            id: event.id,
            OR: [{ startsAt: null }, { startsAt: { lte: now } }],
          },
          data: { startsAt },
        });
      }
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === 'P2002') {
        throw new Error(
          'A seed email or event code is already in use by another record.',
          { cause: error },
        );
      }
      throw new Error(`Database seeding failed (${error.code}).`, {
        cause: error,
      });
    }
    throw new Error(
      'Database seeding failed. Check DATABASE_URL and the applied migrations.',
      { cause: error },
    );
  } finally {
    await prisma.$disconnect();
  }

  console.log('Seeded three sample events and two accounts.');
}

await seed().catch((error: unknown) => {
  console.error(
    error instanceof Error ? error.message : 'Database seeding failed.',
  );
  process.exitCode = 1;
});
