import { randomBytes, randomUUID } from 'node:crypto';
import { PrismaPg } from '@prisma/adapter-pg';
import request, { type Response } from 'supertest';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import app from '../../src/app.js';
import { signAccessToken } from '../../src/auth/jwt.js';
import { Prisma, PrismaClient } from '../../src/generated/prisma/client.js';
import { postgresRowLimit } from './sql-query.js';

const connectionString = process.env.DATABASE_URL;
if (!connectionString)
  throw new Error('Set DATABASE_URL to the test database.');

// Pagination needs a dataset isolated from other integration tests.
const schema = `event_pagination_${randomUUID().replaceAll('-', '')}`;
const schemaIdentifier = Prisma.raw(`"${schema}"`);
const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString }, { schema }),
  log: [{ emit: 'event', level: 'query' }],
});

vi.mock('../../src/db.js', () => ({ getPrisma: () => prisma }));

const maximumLimit = 50;
const defaultLimit = 20;
const firstStart = Date.now() + 24 * 60 * 60 * 1000;

function eventFixture(index: number) {
  const id = randomUUID();
  return {
    id,
    code: id.replaceAll('-', '').slice(0, 12).toUpperCase(),
    title: `Pagination concert ${index + 1}`,
    startsAt: new Date(firstStart + index * 60_000).toISOString(),
    availableSeats: 12,
    ticketPrice: '29.50',
  };
}

const events = Array.from({ length: maximumLimit + 2 }, (_, index) =>
  eventFixture(index),
);

const queries: { query: string; params: string }[] = [];
prisma.$on('query', ({ query, params }) => queries.push({ query, params }));
let schemaCreated = false;
let token: string;

beforeAll(async () => {
  vi.stubEnv('JWT_SECRET', randomBytes(32).toString('base64url'));
  await prisma.$executeRaw`CREATE SCHEMA ${schemaIdentifier}`;
  schemaCreated = true;
  await prisma.$executeRaw`
    CREATE TABLE ${schemaIdentifier}."events" (LIKE "public"."events" INCLUDING ALL)
  `;
  await prisma.event.createMany({
    data: [
      ...events,
      { ...eventFixture(-1), deletedAt: new Date() },
      { ...eventFixture(-2), startsAt: new Date(Date.now() - 60_000) },
    ],
  });
  token = await signAccessToken(randomUUID());
});

beforeEach(() => {
  queries.length = 0;
});

afterAll(async () => {
  try {
    if (schemaCreated) {
      await prisma.$executeRaw`DROP SCHEMA ${schemaIdentifier} CASCADE`;
    }
  } finally {
    vi.unstubAllEnvs();
    await prisma.$disconnect();
  }
});

function listEvents(query: { page?: number; limit?: number | string }) {
  return request(app)
    .get('/api/events')
    .set('Authorization', `Bearer ${token}`)
    .query(query);
}

function expectPage(
  response: Response,
  pageEvents: typeof events,
  hasMore: boolean,
  limit: number,
) {
  expect(response.status).toBe(200);
  expect(queries).toHaveLength(1);
  const { query } = queries[0];
  expect(query).toMatch(/^\s*SELECT\b/i);
  expect(query).not.toMatch(/\bCOUNT\s*\(/i);
  const body = response.body as { hasMore?: unknown };
  expect(body.hasMore).toBe(hasMore);
  expect(response.body).toEqual({ events: pageEvents, hasMore });
  expect(postgresRowLimit(queries[0])).toBe(limit + 1);
}

it('returns the first page and determines hasMore without counting rows', async () => {
  const response = await listEvents({ page: 1, limit: 2 });

  expectPage(response, events.slice(0, 2), true, 2);
});

it('returns the next page in start-time order', async () => {
  const response = await listEvents({ page: 2, limit: 2 });

  expectPage(response, events.slice(2, 4), true, 2);
});

it('returns hasMore false when the last page is exactly full', async () => {
  const response = await listEvents({ page: events.length / 2, limit: 2 });

  expectPage(response, events.slice(-2), false, 2);
});

it.each([
  { page: events.length / 2 + 1, limit: 2 },
  { page: Number.MAX_SAFE_INTEGER, limit: 1 },
])(
  'returns an empty page and hasMore false past the end ($page)',
  async ({ page, limit }) => {
    const response = await listEvents({ page, limit });

    expectPage(response, [], false, limit);
  },
);

it('accepts the maximum page size and reports more results', async () => {
  const response = await listEvents({ limit: maximumLimit });

  expectPage(response, events.slice(0, maximumLimit), true, maximumLimit);
});

it('bounds search at the maximum page size and determines hasMore in one read', async () => {
  const response = await request(app)
    .get('/api/events/search')
    .set('Authorization', `Bearer ${token}`)
    .query({ search: 'Pagination concert', limit: maximumLimit });

  expectPage(response, events.slice(0, maximumLimit), true, maximumLimit);
});

it('returns hasMore false on a partial final page', async () => {
  const response = await listEvents({ page: 2, limit: maximumLimit });

  expectPage(response, events.slice(maximumLimit), false, maximumLimit);
});

it('uses the default limit when only a page is supplied', async () => {
  const response = await listEvents({ page: 2 });

  expectPage(
    response,
    events.slice(defaultLimit, 2 * defaultLimit),
    true,
    defaultLimit,
  );
});

it.each([0, -1, '1.5', 'not-a-number', '', maximumLimit + 1])(
  'rejects an invalid limit of %j before querying events',
  async (limit) => {
    const response = await listEvents({ page: 1, limit });

    expect(response.status).toBe(400);
    expect(response.body).toEqual({ error: 'Invalid event pagination.' });
    expect(queries).toHaveLength(0);
  },
);

it('rejects a page that would put the offset outside the safe integer range', async () => {
  const response = await listEvents({
    page: Number.MAX_SAFE_INTEGER,
    limit: maximumLimit,
  });

  expect(response.status).toBe(400);
  expect(queries).toHaveLength(0);
});
