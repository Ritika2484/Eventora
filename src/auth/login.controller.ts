import type { RequestHandler } from 'express';
import { createAuthErrorHandler, sendError } from './auth-errors.js';
import { loginSchema } from './credentials.validation.js';
import { loginUser } from './login.service.js';

const invalidRequest = 'Invalid login request.';

export const login: RequestHandler = async (request, response) => {
  const input = loginSchema.safeParse(request.body);
  if (!input.success) {
    return sendError(response, 400, invalidRequest);
  }

  const result = await loginUser(input.data);
  if (!result) {
    return sendError(response, 401, 'Invalid credentials.');
  }

  response.set('Cache-Control', 'no-store').status(200).json(result);
};

export const handleLoginError = createAuthErrorHandler(
  invalidRequest,
  'Login failed.',
);
