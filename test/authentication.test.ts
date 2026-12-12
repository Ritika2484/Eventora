import { randomBytes, randomUUID } from 'node:crypto';
import express, { type RequestHandler } from 'express';
import { SignJWT } from 'jose';
import request from 'supertest';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { requireAuth } from '../src/auth/auth.middleware.js';

const jwtSecret = randomBytes(32).toString('base64url');
const userId = randomUUID();

beforeAll(() => {
  vi.stubEnv('JWT_SECRET', jwtSecret);
  vi.stubEnv('DATABASE_URL', undefined);
});

afterAll(() => {
  vi.unstubAllEnvs();
});

function signToken({
  secret = jwtSecret,
  issuedAt = Math.floor(Date.now() / 1000),
  includeExpiry = true,
} = {}) {
  const token = new SignJWT({})
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setSubject(userId)
    .setIssuedAt(issuedAt);
  if (includeExpiry) {
    token.setExpirationTime(issuedAt + 3600);
  }
  return token.sign(Buffer.from(secret, 'utf8'));
}

function protectedApp() {
  const controller: RequestHandler = (_request, response) => {
    response.sendStatus(204);
  };
  const protectedController = vi.fn(controller);

  const app = express();
  app.get('/protected', requireAuth, protectedController);
  return { app, protectedController };
}

async function expectUnauthorized(authorization?: string) {
  const { app, protectedController } = protectedApp();
  const protectedRequest = request(app).get('/protected');
  if (authorization !== undefined) {
    protectedRequest.set('Authorization', authorization);
  }

  const response = await protectedRequest;

  expect(protectedController).not.toHaveBeenCalled();
  expect(response.status).toBe(401);
}

it('rejects a request with no JWT before the protected controller', async () => {
  await expectUnauthorized();
});

it('rejects a malformed JWT before the protected controller', async () => {
  await expectUnauthorized('Bearer not-a-jwt');
});

it('rejects a JWT signed with a different key before the protected controller', async () => {
  const token = await signToken({
    secret: randomBytes(32).toString('base64url'),
  });

  await expectUnauthorized(`Bearer ${token}`);
});

it('rejects a signed but expired JWT before the protected controller', async () => {
  const token = await signToken({
    issuedAt: Math.floor(Date.now() / 1000) - 7200,
  });

  await expectUnauthorized(`Bearer ${token}`);
});

it('rejects a signed JWT with no expiry before the protected controller', async () => {
  const token = await signToken({ includeExpiry: false });

  await expectUnauthorized(`Bearer ${token}`);
});

it('calls the protected controller once for a valid JWT', async () => {
  const { app, protectedController } = protectedApp();
  const token = await signToken();
  const response = await request(app)
    .get('/protected')
    .set('Authorization', `Bearer ${token}`);

  expect(response.status).toBe(204);
  expect(protectedController).toHaveBeenCalledTimes(1);
  const authenticatedUserId: unknown =
    protectedController.mock.calls[0]?.[1].locals.userId;
  expect(authenticatedUserId).toBe(userId);
});
