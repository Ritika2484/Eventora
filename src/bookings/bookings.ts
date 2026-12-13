import { Router } from 'express';
import { requireAuth } from '../auth/auth.middleware.js';
import { withErrorMessages } from '../http/errors.js';
import { parseJsonBody } from '../http/json-body.js';
import { validateBody } from '../http/validate-body.js';
import {
  bookEvent,
  cancelMyBooking,
  createBooking,
  listMyBookings,
} from './booking.controller.js';
import {
  bookingRequestSchema,
  eventBookingSchema,
} from './booking.validation.js';

export const bookingsRouter = Router();

bookingsRouter.get('/me', requireAuth, listMyBookings);
bookingsRouter.post('/:id/cancel', requireAuth, cancelMyBooking);

const invalidBookingRequest = 'Invalid booking request.';
const bookingRequestMiddleware = [
  requireAuth,
  withErrorMessages({
    invalidRequest: invalidBookingRequest,
    serverError: 'Booking request failed.',
  }),
  parseJsonBody,
];

bookingsRouter.post(
  '/',
  ...bookingRequestMiddleware,
  validateBody(bookingRequestSchema, invalidBookingRequest),
  createBooking,
);

export const bookEventHandlers = [
  ...bookingRequestMiddleware,
  validateBody(eventBookingSchema, invalidBookingRequest),
  bookEvent,
];
