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

  const submitWrongPassword = () =>
    request(app)
      .post('/api/auth/login')
      .send({ email, password: 'incorrect-fixture-password' });
  const failedAttemptLimit = 5;
  for (let attempt = 0; attempt < failedAttemptLimit; attempt++) {
    const response = await submitWrongPassword();
    expect(response.status).toBe(401);
    expect(response.body).toEqual({ error: 'Invalid credentials.' });
  }

  const blocked = await submitWrongPassword();
  expect(blocked.status).toBe(429);
  expect(blocked.body).toHaveProperty('error');
  expect(blocked.body).not.toHaveProperty('token');
  expect(findUser).toHaveBeenCalledTimes(failedAttemptLimit);
});
