import { randomBytes, randomUUID } from 'node:crypto';
import express, { type RequestHandler } from 'express';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { requireAuth } from '../src/auth/auth.middleware.js';
import { loginUser } from '../src/auth/login.service.js';
import { hashPassword } from '../src/auth/password.js';
import { getPrisma } from '../src/db.js';

const database = vi.hoisted(() => {
  const events = { create: vi.fn(), update: vi.fn(), delete: vi.fn() };
  return { events, eventDelegate: vi.fn(() => events), findUser: vi.fn() };
});

vi.mock('../src/db.js', () => ({
  getPrisma: () => ({
    user: { findUnique: database.findUser },
    get event() {
      return database.eventDelegate();
    },
  }),
}));

const accounts = [
  { id: randomUUID(), email: 'user@example.test', role: 'USER' },
  { id: randomUUID(), email: 'admin@example.test', role: 'ADMIN' },
] as const;
const password = `Aa9!${randomUUID()}`;
let normalToken: string;
let adminToken: string;

const eventId = randomUUID();
const eventActions = [
  { operation: 'create', method: 'post', path: '/admin/events' },
  { operation: 'update', method: 'patch', path: `/admin/events/${eventId}` },
  { operation: 'delete', method: 'delete', path: `/admin/events/${eventId}` },
] as const;
type EventAction = (typeof eventActions)[number];

const eventOperations = {
  create: () =>
    getPrisma().event.create({
      data: { code: 'ADMIN-FIXTURE', availableSeats: 5 },
    }),
  update: () =>
    getPrisma().event.update({
      where: { id: eventId },
      data: { availableSeats: 4 },
    }),
  delete: () => getPrisma().event.delete({ where: { id: eventId } }),
};

beforeAll(async () => {
  vi.stubEnv('JWT_SECRET', randomBytes(32).toString('base64url'));
  const passwordHash = await hashPassword(password);
  database.findUser.mockImplementation(
    ({ where }: { where: { id?: string; email?: string } }) => {
      const account = accounts.find(
        ({ id, email }) => id === where.id || email === where.email,
      );
      return Promise.resolve(account ? { ...account, passwordHash } : null);
    },
  );

  normalToken = await loginAs(accounts[0].email);
  adminToken = await loginAs(accounts[1].email);
});

beforeEach(() => {
  vi.clearAllMocks();
});

afterAll(() => {
  vi.unstubAllEnvs();
});

async function loginAs(email: string): Promise<string> {
  const session = await loginUser({ email, password });
  if (!session)
    throw new Error('Could not issue a token for the test account.');
  return session.token;
}

// Resolve the admin guard after authentication so early rejection can be tested separately.
const authorizeAdmin: RequestHandler = async (request, response, next) => {
  const { requireAdmin } = await vi.importActual<{
    requireAdmin: RequestHandler;
  }>('../src/auth/admin.middleware.js');
  return requireAdmin(request, response, next);
};

async function requestEvent(action: EventAction, token?: string) {
  const controller: RequestHandler = async (_request, response) => {
    await eventOperations[action.operation]();
    response.sendStatus(204);
  };
  const eventController = vi.fn(controller);
  const app = express();
  app[action.method](action.path, requireAuth, authorizeAdmin, eventController);

  const eventRequest = request(app)[action.method](action.path);
  if (token) {
    eventRequest.set('Authorization', `Bearer ${token}`);
  }
  const response = await eventRequest;
  return { response, eventController };
}

async function expectDenied(
  action: EventAction,
  status: number,
  token?: string,
) {
  const { response, eventController } = await requestEvent(action, token);

  expect(eventController).not.toHaveBeenCalled();
  expect(database.eventDelegate).not.toHaveBeenCalled();
  for (const operation of Object.values(database.events)) {
    expect(operation).not.toHaveBeenCalled();
  }
  expect(response.status).toBe(status);
}

it.each(eventActions)(
  'denies event $operation for a normal user',
  async (action) => {
    await expectDenied(action, 403, normalToken);
  },
);

it('blocks event creation with no authentication', async () => {
  await expectDenied(eventActions[0], 401);
});

it('blocks event creation with an invalid token', async () => {
  await expectDenied(eventActions[0], 401, 'not-a-jwt');
});

it.each(eventActions)(
  'allows an administrator to $operation an event',
  async (action) => {
    const { response, eventController } = await requestEvent(
      action,
      adminToken,
    );

    expect(response.status).toBe(204);
    expect(eventController).toHaveBeenCalledTimes(1);
    expect(database.events[action.operation]).toHaveBeenCalledTimes(1);
  },
);
