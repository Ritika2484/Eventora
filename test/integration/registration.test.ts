import { randomUUID } from 'node:crypto';
import request, { type Response } from 'supertest';
import { afterAll, afterEach, expect, it } from 'vitest';
import app from '../../src/app.js';
import { getPrisma } from '../../src/db.js';

type RegistrationInput = {
  email: string;
  password: string;
  role?: 'ADMIN';
};

const prisma = getPrisma();
const fixtureEmails = new Set<string>();

afterEach(async () => {
  const emails = [...fixtureEmails];
  fixtureEmails.clear();
  await prisma.user.deleteMany({ where: { email: { in: emails } } });
});

afterAll(() => prisma.$disconnect());

function credentials({
  email = `registration-${randomUUID()}@example.test`,
  password = `Aa9!${randomUUID()}`,
} = {}) {
  fixtureEmails.add(email);
  return { email, password };
}

function expectNoSecrets(response: Response, ...secrets: string[]) {
  const contents = `${JSON.stringify(response.headers)}\n${response.text}`;
  expect(response.text).not.toMatch(/"password_?hash"\s*:/i);
  for (const secret of secrets) {
    expect(contents).not.toContain(secret);
  }
}

async function register(input: RegistrationInput, ...storedHashes: string[]) {
  const response = await request(app).post('/api/auth/register').send(input);
  expectNoSecrets(response, input.password, ...storedHashes);
  return response;
}

async function expectRejectedRegistration(
  input: RegistrationInput,
  status: number,
) {
  const response = await register(input);

  expect(response.status).toBe(status);
  await expect(
    prisma.user.findUnique({ where: { email: input.email } }),
  ).resolves.toBeNull();
}

it('registers a normal user and keeps the password private', async () => {
  const input = credentials();
  const response = await register({
    ...input,
    email: ` ${input.email.toUpperCase()} `,
  });

  expect(response.status).toBe(201);
  expect(response.text).not.toMatch(/"password"\s*:/i);

  const user = await prisma.user.findUniqueOrThrow({
    where: { email: input.email },
    select: { id: true, email: true, role: true, passwordHash: true },
  });
  expect(user.role).toBe('USER');
  expect(user.passwordHash).toBeTruthy();
  expect(user.passwordHash).not.toBe(input.password);
  expectNoSecrets(response, user.passwordHash ?? '');
  expect(response.body).toMatchObject({
    id: user.id,
    email: user.email,
    role: 'USER',
  });
});

it('rejects a duplicate email and preserves the existing account', async () => {
  const input = credentials();
  const passwordHash = `fixture-hash-${randomUUID()}`;
  const existingUser = await prisma.user.create({
    data: { email: input.email, passwordHash },
    select: { id: true, passwordHash: true },
  });

  const response = await register(input, passwordHash);

  expect(response.status).toBe(409);
  await expect(
    prisma.user.findUnique({
      where: { email: input.email },
      select: { id: true, passwordHash: true },
    }),
  ).resolves.toEqual(existingUser);
});

it.each([
  {
    reason: 'without an @',
    email: `registration-${randomUUID()}.example.test`,
  },
  { reason: 'without a local part', email: `@${randomUUID()}.example.test` },
  { reason: 'without a domain', email: `registration-${randomUUID()}@` },
])('rejects an email $reason', async ({ email }) => {
  await expectRejectedRegistration(credentials({ email }), 400);
});

it('rejects a weak password', async () => {
  await expectRejectedRegistration(credentials({ password: 'wK7!' }), 400);
});

it('rejects an attempt to register as an administrator', async () => {
  await expectRejectedRegistration({ ...credentials(), role: 'ADMIN' }, 403);
});
