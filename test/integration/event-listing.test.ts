import { randomBytes, randomUUID } from 'node:crypto';
import request, { type Response } from 'supertest';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import app from '../../src/app.js';
import { signAccessToken } from '../../src/auth/jwt.js';
import { getPrisma } from '../../src/db.js';

const prisma = getPrisma();
const userId = randomUUID();
const eventIds: string[] = [];
const dayInMilliseconds = 24 * 60 * 60 * 1000;
let token: string;

beforeAll(async () => {
  vi.stubEnv('JWT_SECRET', randomBytes(32).toString('base64url'));
  await prisma.user.create({
    data: { id: userId, email: `event-listing-${userId}@example.test` },
  });
  token = await signAccessToken(userId);
});

afterAll(async () => {
  try {
    await prisma.event.deleteMany({ where: { id: { in: eventIds } } });
    await prisma.user.deleteMany({ where: { id: userId } });
  } finally {
    vi.unstubAllEnvs();
    await prisma.$disconnect();
  }
});

function eventFixture(title: string, daysFromNow: number) {
  const id = randomUUID();
  eventIds.push(id);
  return {
    id,
    code: id.replaceAll('-', '').slice(0, 12).toUpperCase(),
    title,
    startsAt: new Date(Date.now() + daysFromNow * dayInMilliseconds),
    availableSeats: 12,
    ticketPrice: '29.50',
  };
}

type EventFixture = ReturnType<typeof eventFixture>;

function listEvents() {
  return request(app)
    .get('/api/events')
    .set('Authorization', `Bearer ${token}`);
}

function listedFixtures(response: Response, fixtures: EventFixture[]) {
  expect(response.status).toBe(200);
  expect(response.headers['content-type']).toMatch(/^application\/json\b/i);
  expect(Array.isArray(response.body)).toBe(true);
  const events = response.body as { id: string }[];
  const fixtureIds = new Set<string>(fixtures.map(({ id }) => id));
  return events.filter(({ id }) => fixtureIds.has(id));
}

function publicEvent({
  id,
  code,
  title,
  startsAt,
  availableSeats,
  ticketPrice,
}: EventFixture) {
  return {
    id,
    code,
    title,
    startsAt: startsAt.toISOString(),
    availableSeats,
    ticketPrice,
  };
}

it('requires authentication to list events', async () => {
  const response = await request(app).get('/api/events');

  expect(response.status).toBe(401);
  expect(response.headers['www-authenticate']).toBe('Bearer');
});

it('lists only upcoming events in ascending start time with their public fields for a normal user', async () => {
  const later = eventFixture('Acoustic concert', 2);
  const past = eventFixture('Past concert', -1);
  const earlier = eventFixture('Zither recital', 1);
  const sameStart = {
    ...eventFixture('Piano recital', 1),
    startsAt: earlier.startsAt,
  };
  const earliest = [earlier, sameStart].sort((a, b) =>
    a.id.localeCompare(b.id),
  );
  const fixtures = [later, past, ...earliest.toReversed()];
  await prisma.event.createMany({ data: fixtures });

  const response = await listEvents();

  expect(listedFixtures(response, fixtures)).toEqual([
    ...earliest.map(publicEvent),
    publicEvent(later),
  ]);
});

it('excludes an upcoming event that has been soft-deleted', async () => {
  const active = eventFixture('Active concert', 2);
  const deleted = eventFixture('Deleted concert', 1);
  const fixtures = [active, deleted];
  await prisma.event.createMany({ data: fixtures });
  const updated = await prisma.$executeRaw`
    UPDATE "events" SET "deleted_at" = CURRENT_TIMESTAMP
    WHERE "id" = ${deleted.id}::uuid
  `;
  expect(updated).toBe(1);

  const response = await listEvents();

  expect(listedFixtures(response, fixtures)).toEqual([publicEvent(active)]);
});
