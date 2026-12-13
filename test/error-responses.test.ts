import { randomBytes, randomUUID } from 'node:crypto';
import request, { type Response } from 'supertest';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { requireAdmin } from '../src/auth/admin.middleware.js';
import { requireAuth } from '../src/auth/auth.middleware.js';
import { signAccessToken } from '../src/auth/jwt.js';
import { loginRouter } from '../src/auth/login.js';

const { createUser, findUser } = vi.hoisted(() => ({
  createUser: vi.fn(),
  findUser: vi.fn(),
}));

vi.mock('../src/db.js', () => ({
  getPrisma: () => ({ user: { create: createUser, findUnique: findUser } }),
}));

// Use the real app's error handling on a test-only protected route.
const protectedRoute = '/test-protected';
loginRouter.get(
  protectedRoute,
  requireAuth,
  requireAdmin,
  (_request, response) => {
    response.sendStatus(204);
  },
);

const { default: app } = await import('../src/app.js');
const appEnvironment: unknown = app.get('env');
const protectedPath = `/api/auth${protectedRoute}`;
const credentials = {
  email: 'error-test@example.test',
  password: `Aa9!${randomUUID()}`,
};
const databaseError = new Error('fixture-private-database-details');
const privateStackFrame = 'fixturePrivateDatabaseOperation';
databaseError.stack = `${databaseError.name}: ${databaseError.message}\n    at ${privateStackFrame} (database-driver.ts:12:34)`;

let token: string;

beforeAll(async () => {
  vi.stubEnv('JWT_SECRET', randomBytes(32).toString('base64url'));
  token = await signAccessToken(randomUUID());
});

afterEach(() => {
  createUser.mockReset();
  findUser.mockReset();
  app.set('env', appEnvironment);
});

afterAll(() => {
  vi.unstubAllEnvs();
});

function expectErrorResponse(
  response: Response,
  status: number,
  message: string,
) {
  expect(response.status).toBe(status);
  expect(response.headers['content-type']).toMatch(/^application\/json\b/i);
  expect(response.body).toEqual({ error: message });
}

function expectNoInternalDetails(response: Response) {
  const contents = `${JSON.stringify(response.headers)}\n${response.text}`;
  expect(contents).not.toContain(privateStackFrame);
  expect(contents).not.toContain(databaseError.message);
}

it('returns a JSON validation error for invalid registration details', async () => {
  const response = await request(app)
    .post('/api/auth/register')
    .send({ ...credentials, email: 'invalid-email' });

  expectErrorResponse(response, 400, 'Invalid registration details.');
});

it.each([
  { action: 'login', message: 'Invalid login request.' },
  { action: 'register', message: 'Invalid registration request.' },
])(
  'rejects an oversized $action body before accessing users',
  async ({ action, message }) => {
    const body = JSON.stringify(credentials) + ' '.repeat(100 * 1024);
    const response = await request(app)
      .post(`/api/auth/${action}`)
      .set('Content-Type', 'application/json')
      .send(body);

    expectErrorResponse(response, 413, message);
    expect(findUser).not.toHaveBeenCalled();
    expect(createUser).not.toHaveBeenCalled();
  },
);

it.each([
  { reason: 'truncated JSON', body: '{"email":' },
  { reason: 'a JSON array', body: '[]' },
  {
    reason: 'an object-valued password',
    body: JSON.stringify({
      ...credentials,
      password: { value: credentials.password },
    }),
  },
])(
  'rejects a login body containing $reason before looking up the user',
  async ({ body }) => {
    const response = await request(app)
      .post('/api/auth/login')
      .set('Content-Type', 'application/json')
      .send(body);

    expectErrorResponse(response, 400, 'Invalid login request.');
    expect(findUser).not.toHaveBeenCalled();
  },
);

it('returns a JSON authentication error with a Bearer challenge', async () => {
  const response = await request(app).get(protectedPath);

  expectErrorResponse(response, 401, 'Unauthorized.');
  expect(response.headers['www-authenticate']).toBe('Bearer');
});

it('returns a JSON authorization error for users without the required role', async () => {
  findUser.mockResolvedValueOnce({ role: 'USER' });
  const response = await request(app)
    .get(protectedPath)
    .set('Authorization', `Bearer ${token}`);

  expectErrorResponse(response, 403, 'Forbidden.');
});

it('returns a JSON error for an unregistered API route', async () => {
  const response = await request(app).get('/api/unregistered-route');

  expectErrorResponse(response, 404, 'Not found.');
});

it('returns a sanitized JSON server error when the login lookup fails', async () => {
  findUser.mockRejectedValueOnce(databaseError);
  const response = await request(app).post('/api/auth/login').send(credentials);

  expectNoInternalDetails(response);
  expectErrorResponse(response, 500, 'Login failed.');
});

it.each(['development', 'production'])(
  'returns a sanitized JSON server error for an unhandled failure in %s mode',
  async (environment) => {
    app.set('env', environment);
    findUser.mockRejectedValueOnce(databaseError);
    const response = await request(app)
      .get(protectedPath)
      .set('Authorization', `Bearer ${token}`);

    expectNoInternalDetails(response);
    expectErrorResponse(response, 500, 'Internal server error.');
  },
);
