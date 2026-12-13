import { Router } from 'express';
import { withErrorMessages } from '../http/errors.js';
import { parseJsonBody } from '../http/json-body.js';
import { validateBody } from '../http/validate-body.js';
import { authRequestLimit } from './auth-rate-limits.js';
import { register } from './registration.controller.js';
import { registrationSchema } from './registration.validation.js';

export const registrationRouter = Router();

registrationRouter.post(
  '/register',
  authRequestLimit,
  withErrorMessages({
    invalidRequest: 'Invalid registration request.',
    serverError: 'Registration failed.',
  }),
  parseJsonBody,
  validateBody(registrationSchema, 'Invalid registration details.'),
  register,
);
