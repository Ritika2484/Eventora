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
const now = Date.now();
const titleTerm = `Lumen-${randomUUID()}`;
let token: string;

function eventFixture(title: string, daysFromNow: number) {
  const id = randomUUID();
  eventIds.push(id);
  return {
    id,
    code: id.replaceAll('-', '').slice(0, 12).toUpperCase(),
    title,
    startsAt: new Date(now + daysFromNow * dayInMilliseconds),
    availableSeats: 12,
    ticketPrice: '29.50',
  };
}

const earlier = eventFixture(`Evening ${titleTerm} Concert`, 2);
const later = eventFixture(`Matinee ${titleTerm} Concert`, 3);

beforeAll(async () => {
  vi.stubEnv('JWT_SECRET', randomBytes(32).toString('base64url'));
  await prisma.user.create({
    data: { id: userId, email: `event-search-${userId}@example.test` },
  });
  await prisma.event.createMany({
    data: [
      later,
      eventFixture('Acoustic recital', 1),
      eventFixture(`Past ${titleTerm} Concert`, -1),
      {
        ...eventFixture(`Deleted ${titleTerm} Concert`, 1),
        deletedAt: new Date(),
      },
      earlier,
    ],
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

function listEvents() {
  return request(app)
    .get('/api/events')
    .set('Authorization', `Bearer ${token}`);
}

function expectEventIds(response: Response, ids: string[]) {
  expect(response.status).toBe(200);
  expect(Array.isArray(response.body)).toBe(true);
  const events = response.body as { id: string }[];
  expect(events.map(({ id }) => id)).toEqual(ids);
}

it('matches a name fragment case-insensitively and lists only upcoming, non-deleted matches', async () => {
  const response = await listEvents().query({
    search: titleTerm.toUpperCase(),
  });

  expectEventIds(response, [earlier.id, later.id]);
});

it('matches a venue fragment case-insensitively alongside a name match', async () => {
  const term = `Juniper-${randomUUID()}`;
  const venueMatch = eventFixture('String quartet', 2);
  const nameMatch = eventFixture(`Evening ${term} Concert`, 3);
  await prisma.event.createMany({ data: [venueMatch, nameMatch] });
  const updated = await prisma.$executeRaw`
    UPDATE "events" SET "venue" = ${`North ${term} Hall`}
    WHERE "id" = ${venueMatch.id}::uuid
  `;
  expect(updated).toBe(1);

  const response = await listEvents().query({ search: term.toLowerCase() });

  expectEventIds(response, [venueMatch.id, nameMatch.id]);
});

it('returns an empty array when no event matches', async () => {
  const response = await listEvents().query({
    search: `Unmatched-${randomUUID()}`,
  });

  expectEventIds(response, []);
});

it('filters events before paginating and calculating hasMore', async () => {
  const response = await listEvents().query({
    search: titleTerm.toUpperCase(),
    limit: 2,
  });

  expect(response.status).toBe(200);
  expect(response.body).toMatchObject({
    events: [{ id: earlier.id }, { id: later.id }],
    hasMore: false,
  });
});

it.each([
  { reason: 'empty', query: 'search=' },
  { reason: 'whitespace-only', query: 'search=%20%09%20' },
  { reason: 'repeated', query: 'search=first&search=second' },
])('returns 400 for a $reason search parameter', async ({ query }) => {
  const response = await listEvents().query(query);

  expect(response.status).toBe(400);
});
