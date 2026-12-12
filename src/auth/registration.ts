import { json, Router } from 'express';
import { withErrorMessages } from '../http/errors.js';
import { validateBody } from '../http/validate-body.js';
import { register } from './registration.controller.js';
import { registrationSchema } from './registration.validation.js';

export const registrationRouter = Router();

registrationRouter.post(
  '/register',
  withErrorMessages({
    invalidRequest: 'Invalid registration request.',
    serverError: 'Registration failed.',
  }),
  json(),
  validateBody(registrationSchema, 'Invalid registration details.'),
  register,
);
