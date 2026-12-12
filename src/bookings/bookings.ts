import { json, Router } from 'express';
import { requireAuth } from '../auth/auth.middleware.js';
import { withErrorMessages } from '../http/errors.js';
import { validateBody } from '../http/validate-body.js';
import { bookingErrorMessages, createBooking } from './booking.controller.js';
import { bookingRequestSchema } from './booking.validation.js';

export const bookingsRouter = Router();

bookingsRouter.post(
  '/',
  requireAuth,
  withErrorMessages(bookingErrorMessages),
  json(),
  validateBody(bookingRequestSchema, bookingErrorMessages.invalidRequest),
  createBooking,
);
