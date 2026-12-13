import { Router } from 'express';
import { withErrorMessages } from '../http/errors.js';
import { parseJsonBody } from '../http/json-body.js';
import { validateBody } from '../http/validate-body.js';
import { authRequestLimit, loginFailureLimit } from './auth-rate-limits.js';
import { loginSchema } from './credentials.validation.js';
import { login } from './login.controller.js';

export const loginRouter = Router();

const invalidRequest = 'Invalid login request.';

loginRouter.post(
  '/login',
  authRequestLimit,
  withErrorMessages({ invalidRequest, serverError: 'Login failed.' }),
  parseJsonBody,
  validateBody(loginSchema, invalidRequest),
  loginFailureLimit,
  login,
);
