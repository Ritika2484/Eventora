import { randomBytes, randomUUID } from 'node:crypto';
import request, { type Response } from 'supertest';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import app from '../../src/app.js';
import { signAccessToken } from '../../src/auth/jwt.js';
import { getPrisma } from '../../src/db.js';
import { Prisma } from '../../src/generated/prisma/client.js';

const prisma = getPrisma();
const userId = randomUUID();
const hourInMilliseconds = 60 * 60 * 1000;
const dayInMilliseconds = 24 * hourInMilliseconds;
const now = Date.now();
const start = now + 3 * dayInMilliseconds;
const end = start + dayInMilliseconds;
const dateRange = {
  startDate: new Date(start).toISOString(),
  endDate: new Date(end).toISOString(),
};
const priceRange = { minPrice: '9.50', maxPrice: '10.50' };
const category = `music-${randomUUID()}`;
const differentCategory = `spoken-word-${randomUUID()}`;
let token: string;

function eventFixture(title: string, startTime: number, ticketPrice: string) {
  const id = randomUUID();
  return {
    id,
    code: id.replaceAll('-', '').slice(0, 12).toUpperCase(),
    title,
    startsAt: new Date(startTime),
    availableSeats: 10,
    ticketPrice,
  };
}

const atStart = eventFixture('Lower boundaries', start, priceRange.minPrice);
const atEnd = eventFixture('Upper boundaries', end, priceRange.maxPrice);
const beforeStart = eventFixture('Before the window', start - 1, '10.00');
const afterEnd = eventFixture('After the window', end + 1, '10.00');
const belowMinimum = eventFixture(
  'Below the minimum',
  start + hourInMilliseconds,
  '9.49',
);
const aboveMaximum = eventFixture(
  'Above the maximum',
  start + 2 * hourInMilliseconds,
  '10.51',
);
const otherCategory = eventFixture(
  'Different category',
  start + 4 * hourInMilliseconds,
  '10.00',
);
const uncategorized = eventFixture(
  'Uncategorized event',
  start + 5 * hourInMilliseconds,
  '10.00',
);
const past = eventFixture('Past event', now - dayInMilliseconds, '10.00');
const deleted = {
  ...eventFixture('Deleted event', start + 3 * hourInMilliseconds, '10.00'),
  deletedAt: new Date(now),
};
const fixtures = [
  atEnd,
  otherCategory,
  beforeStart,
  aboveMaximum,
  afterEnd,
  atStart,
  past,
  belowMinimum,
  deleted,
  uncategorized,
];
const fixtureIds = new Set<string>(fixtures.map(({ id }) => id));

beforeAll(async () => {
  vi.stubEnv('JWT_SECRET', randomBytes(32).toString('base64url'));
  await prisma.user.create({
    data: { id: userId, email: `event-filters-${userId}@example.test` },
  });
  await prisma.event.createMany({ data: fixtures });
  token = await signAccessToken(userId);
});

afterAll(async () => {
  try {
    await prisma.event.deleteMany({ where: { id: { in: [...fixtureIds] } } });
    await prisma.user.deleteMany({ where: { id: userId } });
  } finally {
    vi.unstubAllEnvs();
    await prisma.$disconnect();
  }
});

function filterEvents(filters: Record<string, string>) {
  return request(app)
    .get('/api/events')
    .set('Authorization', `Bearer ${token}`)
    .query(filters);
}

function expectMatchingFixtures(
  response: Response,
  expected: { id: string }[],
) {
  expect(response.status).toBe(200);
  expect(Array.isArray(response.body)).toBe(true);
  const events = response.body as { id: string }[];
  expect(
    events.filter(({ id }) => fixtureIds.has(id)).map(({ id }) => id),
  ).toEqual(expected.map(({ id }) => id));
}

async function assignFixtureCategories() {
  const categorized = fixtures.filter(({ id }) => id !== uncategorized.id);
  const ids = Prisma.join(categorized.map(({ id }) => Prisma.sql`${id}::uuid`));
  const updated = await prisma.$executeRaw`
    UPDATE "events"
    SET "category" = CASE
      WHEN "id" = ${otherCategory.id}::uuid THEN ${differentCategory}
      ELSE ${category}
    END
    WHERE "id" IN (${ids})
  `;
  expect(updated).toBe(categorized.length);
}

it('returns events in the date range including both UTC boundaries', async () => {
  const response = await filterEvents(dateRange);

  expectMatchingFixtures(response, [
    atStart,
    belowMinimum,
    aboveMaximum,
    otherCategory,
    uncategorized,
    atEnd,
  ]);
});

it('returns events in the price range including both decimal boundaries', async () => {
  const response = await filterEvents(priceRange);

  expectMatchingFixtures(response, [
    beforeStart,
    atStart,
    otherCategory,
    uncategorized,
    atEnd,
    afterEnd,
  ]);
});

it('accepts a start date and a maximum price as independent bounds', async () => {
  const response = await filterEvents({
    startDate: dateRange.startDate,
    maxPrice: priceRange.maxPrice,
  });

  expectMatchingFixtures(response, [
    atStart,
    belowMinimum,
    otherCategory,
    uncategorized,
    atEnd,
    afterEnd,
  ]);
});

it('returns only upcoming, non-deleted events in the requested category', async () => {
  await assignFixtureCategories();
  const response = await filterEvents({ category });

  expectMatchingFixtures(response, [
    beforeStart,
    atStart,
    belowMinimum,
    aboveMaximum,
    atEnd,
    afterEnd,
  ]);
});

it('returns only events that satisfy category, date, and price filters together', async () => {
  await assignFixtureCategories();
  const response = await filterEvents({
    category,
    ...dateRange,
    ...priceRange,
  });

  expectMatchingFixtures(response, [atStart, atEnd]);
});

const invalidFilters: { reason: string; filters: Record<string, string> }[] = [
  {
    reason: 'a reversed date range',
    filters: { startDate: dateRange.endDate, endDate: dateRange.startDate },
  },
  {
    reason: 'an invalid start date',
    filters: { ...dateRange, startDate: 'not-a-date' },
  },
  {
    reason: 'an invalid end date',
    filters: { ...dateRange, endDate: '2026-13-01T00:00:00Z' },
  },
  {
    reason: 'a reversed price range',
    filters: { minPrice: priceRange.maxPrice, maxPrice: priceRange.minPrice },
  },
  {
    reason: 'a negative minimum price',
    filters: { ...priceRange, minPrice: '-0.01' },
  },
  {
    reason: 'a nonnumeric maximum price',
    filters: { ...priceRange, maxPrice: 'many' },
  },
  {
    reason: 'a price with fractional cents',
    filters: { ...priceRange, maxPrice: '10.501' },
  },
];

it.each(invalidFilters)('returns 400 for $reason', async ({ filters }) => {
  const response = await filterEvents(filters);

  expect(response.status).toBe(400);
});
