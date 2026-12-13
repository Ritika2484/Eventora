import { randomUUID } from 'node:crypto';
import bcrypt from 'bcrypt';
import request from 'supertest';
import { expect, it, vi } from 'vitest';
import app from '../src/app.js';

const findUser = vi.hoisted(() => vi.fn());

vi.mock('../src/db.js', () => ({
  getPrisma: () => ({ user: { findUnique: findUser } }),
}));

it('throttles a sixth consecutive failed login before another credential lookup', async () => {
  const email = `login-throttling-${randomUUID()}@example.test`;
  const passwordHash = await bcrypt.hash(`Aa9!${randomUUID()}`, 4);
  findUser.mockResolvedValue({
    id: randomUUID(),
    email,
    role: 'USER',
    passwordHash,
  });

  const submitWrongPassword = (inputEmail = email) =>
    request(app)
      .post('/api/auth/login')
      .send({ email: inputEmail, password: 'incorrect-fixture-password' });
  const failedAttemptLimit = 5;
  for (let attempt = 0; attempt < failedAttemptLimit; attempt++) {
    const response = await submitWrongPassword();
    expect(response.status).toBe(401);
    expect(response.body).toEqual({ error: 'Invalid credentials.' });
  }

  const blocked = await submitWrongPassword(` ${email.toUpperCase()} `);
  expect(blocked.status).toBe(429);
  expect(blocked.body).toHaveProperty('error');
  expect(blocked.body).not.toHaveProperty('token');
  expect(blocked.headers['retry-after']).toMatch(/^[1-9]\d*$/);
  expect(findUser).toHaveBeenCalledTimes(failedAttemptLimit);

  vi.setSystemTime(Date.now() + 5 * 60_000);
  try {
    const retry = await submitWrongPassword();
    expect(retry.status).toBe(401);
    expect(findUser).toHaveBeenCalledTimes(failedAttemptLimit + 1);
  } finally {
    vi.useRealTimers();
  }
});
