import { randomBytes, randomUUID } from 'node:crypto';
import { PrismaPg } from '@prisma/adapter-pg';
import request, { type Response } from 'supertest';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import app from '../../src/app.js';
import { signAccessToken } from '../../src/auth/jwt.js';
import { Prisma, PrismaClient } from '../../src/generated/prisma/client.js';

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

const maximumLimit = 100;
const firstStart = Date.now() + 24 * 60 * 60 * 1000;
const events = Array.from({ length: maximumLimit + 2 }, (_, index) => {
  const id = randomUUID();
  return {
    id,
    code: id.replaceAll('-', '').slice(0, 12).toUpperCase(),
    title: `Pagination concert ${index + 1}`,
    startsAt: new Date(firstStart + index * 60_000).toISOString(),
    availableSeats: 12,
    ticketPrice: '29.50',
  };
});

const queries: string[] = [];
prisma.$on('query', ({ query }) => queries.push(query));
let schemaCreated = false;
let token: string;

beforeAll(async () => {
  vi.stubEnv('JWT_SECRET', randomBytes(32).toString('base64url'));
  await prisma.$executeRaw`CREATE SCHEMA ${schemaIdentifier}`;
  schemaCreated = true;
  await prisma.$executeRaw`
    CREATE TABLE ${schemaIdentifier}."events" (LIKE "public"."events" INCLUDING ALL)
  `;
  await prisma.event.createMany({ data: events });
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

function listEvents(page: number, limit: number | string) {
  return request(app)
    .get('/api/events')
    .set('Authorization', `Bearer ${token}`)
    .query({ page, limit });
}

function expectPage(
  response: Response,
  pageEvents: typeof events,
  hasMore: boolean,
) {
  expect(response.status).toBe(200);
  expect(queries).toHaveLength(1);
  expect(queries[0]).toMatch(/^\s*SELECT\b/i);
  expect(queries[0]).not.toMatch(/\bCOUNT\s*\(/i);
  const body = response.body as { hasMore?: unknown };
  expect(body.hasMore).toBe(hasMore);
  expect(response.body).toEqual({ events: pageEvents, hasMore });
  expect(queries[0]).toMatch(/\bLIMIT\b/i);
}

it('returns the first page and determines hasMore without counting rows', async () => {
  const response = await listEvents(1, 2);

  expectPage(response, events.slice(0, 2), true);
});

it('returns the next page in start-time order', async () => {
  const response = await listEvents(2, 2);

  expectPage(response, events.slice(2, 4), true);
});

it('returns hasMore false when the last page is exactly full', async () => {
  const response = await listEvents(events.length / 2, 2);

  expectPage(response, events.slice(-2), false);
});

it('returns an empty page and hasMore false past the end', async () => {
  const response = await listEvents(events.length / 2 + 1, 2);

  expectPage(response, [], false);
});

it('accepts the maximum page size and reports more results', async () => {
  const response = await listEvents(1, maximumLimit);

  expectPage(response, events.slice(0, maximumLimit), true);
});

it('returns hasMore false on a partial final page', async () => {
  const response = await listEvents(2, maximumLimit);

  expectPage(response, events.slice(maximumLimit), false);
});

it.each([0, -1, '1.5', 'not-a-number', '', maximumLimit + 1])(
  'rejects an invalid limit of %j before querying events',
  async (limit) => {
    const response = await listEvents(1, limit);

    expect(response.status).toBe(400);
    expect(queries).toHaveLength(0);
  },
);
