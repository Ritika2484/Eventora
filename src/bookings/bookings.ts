import { json, Router } from 'express';
import { requireAuth } from '../auth/auth.middleware.js';
import { sendError, withErrorMessages } from '../http/errors.js';
import { validateBody } from '../http/validate-body.js';
import { bookingRequestSchema } from './booking.validation.js';

export const bookingsRouter = Router();

const invalidRequest = 'Invalid booking request.';

bookingsRouter.post(
  '/',
  requireAuth,
  withErrorMessages({ invalidRequest, serverError: 'Booking request failed.' }),
  json(),
  validateBody(bookingRequestSchema, invalidRequest),
  (_request, response) => {
    sendError(response, 501, 'Booking creation is unavailable.');
  },
);
