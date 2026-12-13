import { rateLimit } from 'express-rate-limit';
import type { LoginInput } from './credentials.validation.js';

const rateLimitResponse = {
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Too many authentication attempts.' },
} as const;

export const authRequestLimit = rateLimit({
  ...rateLimitResponse,
  identifier: 'auth-ip',
  windowMs: 60_000,
  limit: 30,
});

export const loginFailureLimit = rateLimit({
  ...rateLimitResponse,
  identifier: 'login-email',
  windowMs: 5 * 60_000,
  limit: 5,
  keyGenerator: ({ body }: { body: LoginInput }) => body.email,
  skipSuccessfulRequests: true,
  requestWasSuccessful: (_request, response) => response.statusCode !== 401,
});
