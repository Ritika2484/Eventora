import { json, Router } from 'express';
import { withErrorMessages } from '../http/errors.js';
import { validateBody } from '../http/validate-body.js';
import { loginSchema } from './credentials.validation.js';
import { login } from './login.controller.js';

export const loginRouter = Router();

const invalidRequest = 'Invalid login request.';

loginRouter.post(
  '/login',
  withErrorMessages({ invalidRequest, serverError: 'Login failed.' }),
  json(),
  validateBody(loginSchema, invalidRequest),
  login,
);
