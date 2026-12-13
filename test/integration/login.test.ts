import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import bcrypt from 'bcrypt';
import request, { type Response } from 'supertest';
import { afterAll, afterEach, expect, it, vi } from 'vitest';
import { getPrisma } from '../../src/db.js';

const jwtSecret = randomBytes(32).toString('base64url');
vi.stubEnv('JWT_SECRET', jwtSecret);
const { default: app } = await import('../../src/app.js');

const prisma = getPrisma();
const fixtureEmails = new Set<string>();
const stringMatcher: unknown = expect.any(String);
const numberMatcher: unknown = expect.any(Number);

afterEach(async () => {
  const emails = [...fixtureEmails];
  fixtureEmails.clear();
  await prisma.user.deleteMany({ where: { email: { in: emails } } });
});

afterAll(async () => {
  vi.unstubAllEnvs();
  await prisma.$disconnect();
});

function credentials() {
  const email = `login-${randomUUID()}@example.test`;
  fixtureEmails.add(email);
  return { email, password: `Aa9!${randomUUID()}` };
}

async function createLoginUser() {
  const { email, password } = credentials();
  const passwordHash = await bcrypt.hash(password, 12);
  const user = await prisma.user.create({
    data: { email, passwordHash },
    select: { id: true, email: true, role: true },
  });
  return { user, password, passwordHash };
}

function login(email: string, password: string) {
  return request(app).post('/api/auth/login').send({ email, password });
}

function expectUnauthorized(response: Response, password: string) {
  expect(response.status).toBe(401);
  expect(response.body).toEqual({ error: 'Invalid credentials.' });
  expect(response.text).not.toContain(password);
}

it('returns a signed JWT and minimal user information for valid credentials', async () => {
  const { user, password, passwordHash } = await createLoginUser();
  const response = await login(` ${user.email.toUpperCase()} `, password);

  expect(response.status).toBe(200);
  const body = response.body as { token: string; user: unknown };
  expect(body).toEqual({ token: stringMatcher, user });
  expect(body.token).toMatch(/^[\w-]+\.[\w-]+\.[\w-]+$/);

  const [encodedHeader, encodedPayload, signature] = body.token.split('.');
  const expectedSignature = createHmac('sha256', jwtSecret)
    .update(`${encodedHeader}.${encodedPayload}`)
    .digest('base64url');
  expect(signature).toBe(expectedSignature);

  const header: unknown = JSON.parse(
    Buffer.from(encodedHeader, 'base64url').toString('utf8'),
  );
  const payloadText = Buffer.from(encodedPayload, 'base64url').toString('utf8');
  const payload: unknown = JSON.parse(payloadText);
  expect(header).toEqual({ alg: 'HS256', typ: 'JWT' });
  expect(payload).toEqual({
    sub: user.id,
    iat: numberMatcher,
    exp: numberMatcher,
  });
  expect(payloadText).not.toContain(password);
  expect(payloadText).not.toContain(passwordHash);
});

it('returns 401 for a wrong password', async () => {
  const { user, passwordHash } = await createLoginUser();
  const wrongPassword = `Aa9!${randomUUID()}`;
  const response = await login(user.email, wrongPassword);

  expectUnauthorized(response, wrongPassword);
  expect(response.text).not.toContain(passwordHash);
});

it('returns 401 for an email with no account', async () => {
  const { email, password } = credentials();

  expectUnauthorized(await login(email, password), password);
});
