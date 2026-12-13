import { randomBytes, randomUUID } from 'node:crypto';
import { SignJWT } from 'jose';
import request from 'supertest';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import app from '../../src/app.js';
import { signAccessToken } from '../../src/auth/jwt.js';
import { getPrisma } from '../../src/db.js';

const prisma = getPrisma();
const admin = {
  id: randomUUID(),
  email: `event-admin-${randomUUID()}@example.test`,
  role: 'ADMIN',
} as const;
const normalUser = {
  id: randomUUID(),
  email: `event-user-${randomUUID()}@example.test`,
  role: 'USER',
} as const;
const fixtureEvents: { code: string; title: string }[] = [];
const jwtSecret = randomBytes(32).toString('base64url');
let adminToken: string;
let normalUserToken: string;

beforeAll(async () => {
  vi.stubEnv('JWT_SECRET', jwtSecret);
  await prisma.user.createMany({ data: [admin, normalUser] });
  [adminToken, normalUserToken] = await Promise.all([
    signAccessToken(admin.id),
    signAccessToken(normalUser.id),
  ]);
});

afterAll(async () => {
  try {
    await prisma.event.deleteMany({
      where: {
        OR: [
          { code: { in: fixtureEvents.map(({ code }) => code) } },
          { title: { in: fixtureEvents.map(({ title }) => title) } },
        ],
      },
    });
    await prisma.user.deleteMany({
      where: { id: { in: [admin.id, normalUser.id] } },
    });
  } finally {
    vi.unstubAllEnvs();
    await prisma.$disconnect();
  }
});

function eventInput(availableSeats = 24) {
  const event = {
    code: randomUUID().replaceAll('-', '').slice(0, 12).toUpperCase(),
    title: `Event creation fixture ${randomUUID()}`,
    startsAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
    availableSeats,
    ticketPrice: '39.95',
  };
  fixtureEvents.push(event);
  return event;
}

type EventInput = ReturnType<typeof eventInput>;

function createEvent(payload: object, token = adminToken) {
  return request(app)
    .post('/api/events')
    .set('Authorization', `Bearer ${token}`)
    .send(payload);
}

async function expectEventNotStored({ code, title }: EventInput) {
  await expect(
    prisma.event.findFirst({ where: { OR: [{ code }, { title }] } }),
  ).resolves.toBeNull();
}

it.each([
  { availableSeats: 24, venue: ' Riverside Hall ', category: ' live-music ' },
  { availableSeats: 0, venue: undefined, category: undefined },
])(
  'creates and persists an event with $availableSeats seats for an administrator',
  async ({ availableSeats, venue, category }) => {
    const input = eventInput(availableSeats);
    const response = await createEvent({ ...input, venue, category });

    expect(response.status).toBe(201);
    const event = await prisma.event.findUniqueOrThrow({
      where: { code: input.code },
    });
    expect(response.body).toEqual({ ...input, id: event.id });
    expect(event).toMatchObject({
      code: input.code,
      title: input.title,
      venue: venue?.trim() ?? null,
      category: category?.trim() ?? null,
      startsAt: new Date(input.startsAt),
      availableSeats: input.availableSeats,
    });
    expect(event.ticketPrice.toFixed(2)).toBe(input.ticketPrice);
  },
);

it('rejects a duplicate event code without changing the existing event', async () => {
  const input = eventInput();
  const existingEvent = await prisma.event.create({ data: input });

  const response = await createEvent({ ...input, ticketPrice: '49.95' });

  expect(response.status).toBe(409);
  await expect(
    prisma.event.findUnique({ where: { code: input.code } }),
  ).resolves.toEqual(existingEvent);
});

it('creates one event when concurrent requests use the same code', async () => {
  const input = eventInput();
  const responses = await Promise.all([createEvent(input), createEvent(input)]);

  expect(responses.map(({ status }) => status).sort((a, b) => a - b)).toEqual([
    201, 409,
  ]);
  await expect(
    prisma.event.count({ where: { code: input.code } }),
  ).resolves.toBe(1);
});

const requiredFields = [
  'code',
  'title',
  'startsAt',
  'availableSeats',
  'ticketPrice',
] as const satisfies readonly (keyof EventInput)[];

it.each(requiredFields)('rejects an event without %s', async (field) => {
  const input = eventInput();
  const payload: Partial<EventInput> = { ...input };
  delete payload[field];

  const response = await createEvent(payload);

  expect(response.status).toBe(400);
  await expectEventNotStored(input);
});

it('rejects a negative ticket price', async () => {
  const input = eventInput();
  const response = await createEvent({ ...input, ticketPrice: '-0.01' });

  expect(response.status).toBe(400);
  await expectEventNotStored(input);
});

it.each(['code', 'title', 'venue'] as const)(
  'rejects an event with a null byte in its %s',
  async (field) => {
    const input = eventInput();
    const response = await createEvent({ ...input, [field]: 'event\0text' });

    expect(response.status).toBe(400);
    expect(response.body).toEqual({ error: 'Invalid event details.' });
    await expectEventNotStored(input);
  },
);

it.each([
  { reason: 'negative', availableSeats: -1 },
  { reason: 'fractional', availableSeats: 1.5 },
  { reason: 'nonnumeric', availableSeats: 'many' },
  { reason: 'outside the database integer range', availableSeats: 2 ** 31 },
])('rejects a seat count that is $reason', async ({ availableSeats }) => {
  const input = eventInput();
  const response = await createEvent({ ...input, availableSeats });

  expect(response.status).toBe(400);
  await expectEventNotStored(input);
});

it('forbids a normal user from creating an event', async () => {
  const input = eventInput();
  const response = await createEvent(input, normalUserToken);

  expect(response.status).toBe(403);
  await expectEventNotStored(input);
});

it('uses the stored user role even when a signed token claims administrator access', async () => {
  const tokenWithAdminClaim = await new SignJWT({ role: 'ADMIN' })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(normalUser.id)
    .setExpirationTime('1h')
    .sign(Buffer.from(jwtSecret));
  const input = eventInput();

  const response = await createEvent(input, tokenWithAdminClaim);

  expect(response.status).toBe(403);
  expect(response.body).toEqual({ error: 'Forbidden.' });
  await expectEventNotStored(input);
});
