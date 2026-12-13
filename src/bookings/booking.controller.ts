import type { RequestHandler, Response } from 'express';
import type { ParamsDictionary } from 'express-serve-static-core';
import { z } from 'zod';
import { sendUnauthorized } from '../auth/auth-errors.js';
import { eventIdSchema } from '../events/event-fields.validation.js';
import { sendError } from '../http/errors.js';
import { paginationSchema } from '../http/pagination.js';
import {
  serializeBookingHistory,
  serializeBookingReceipt,
} from './booking-response.js';
import {
  cancelBooking,
  findBookingsForUser,
  reserveTickets,
} from './booking.service.js';
import {
  idempotencyKeySchema,
  type BookingRequest,
  type EventBookingRequest,
} from './booking.validation.js';

const uuidSchema = z.uuid();

function requireBookingUserId(response: Response) {
  const result = uuidSchema.safeParse(response.locals.userId);
  if (result.success) {
    return result.data;
  }
  sendUnauthorized(response);
  return null;
}

async function sendBooking(
  response: Response,
  { eventId, quantity }: BookingRequest,
  requestKey: string | undefined,
) {
  const userId = requireBookingUserId(response);
  if (userId === null) {
    return;
  }

  const key = idempotencyKeySchema.safeParse(requestKey);
  if (!key.success) {
    return sendError(response, 400, 'Invalid idempotency key.');
  }

  const result = await reserveTickets(eventId, userId, quantity, key.data);
  switch (result.status) {
    case 'idempotency-conflict':
      return sendError(
        response,
        409,
        'Idempotency key already used for a different booking request.',
      );
    case 'not-found':
      return sendError(response, 404, 'Event not found.');
    case 'started':
      return sendError(response, 409, 'Event has already started.');
    case 'unscheduled':
      return sendError(response, 409, 'Event is unavailable for booking.');
    case 'insufficient-seats':
      return sendError(response, 409, 'Not enough seats available.');
    case 'total-limit':
      return sendError(
        response,
        409,
        'Booking total exceeds the allowed range.',
      );
    case 'missing-user':
      return sendUnauthorized(response);
    case 'booked':
      response.status(201).json({
        booking: serializeBookingReceipt(result.booking),
        availableSeats: result.availableSeats,
      });
  }
}

export const listMyBookings: RequestHandler = async (request, response) => {
  const userId = requireBookingUserId(response);
  if (userId === null) {
    return;
  }

  const pagination = paginationSchema.safeParse(request.query);
  if (!pagination.success) {
    return sendError(response, 400, 'Invalid booking pagination.');
  }

  const bookings = await findBookingsForUser(userId, pagination.data);
  response.json(bookings.map(serializeBookingHistory));
};

export const cancelMyBooking: RequestHandler = async (request, response) => {
  const userId = requireBookingUserId(response);
  if (userId === null) {
    return;
  }

  const bookingId = uuidSchema.safeParse(request.params.id);
  if (!bookingId.success) {
    return sendError(response, 400, 'Invalid booking ID.');
  }

  const result = await cancelBooking(bookingId.data, userId);
  switch (result.status) {
    case 'not-found':
      return sendError(response, 404, 'Booking not found.');
    case 'already-cancelled':
      return sendError(response, 409, 'Booking has already been cancelled.');
    case 'booking-changed':
      return sendError(response, 409, 'Booking changed during cancellation.');
    case 'quantity-unavailable':
      return sendError(
        response,
        409,
        'Booking has no recorded ticket quantity.',
      );
    case 'seat-limit':
      return sendError(response, 409, 'Seat availability limit exceeded.');
    case 'started':
      return sendError(response, 409, 'Event has already started.');
    case 'unscheduled':
      return sendError(response, 409, 'Event has no scheduled start.');
    case 'cancelled':
      response.json({
        booking: {
          ...serializeBookingReceipt(result.booking),
          status: result.booking.status,
        },
        availableSeats: result.availableSeats,
      });
  }
};

export const bookEvent: RequestHandler<
  ParamsDictionary,
  unknown,
  EventBookingRequest
> = async (request, response) => {
  const eventId = eventIdSchema.safeParse(request.params.id);
  if (!eventId.success) {
    return sendError(response, 400, 'Invalid event ID.');
  }

  await sendBooking(
    response,
    { ...request.body, eventId: eventId.data },
    request.get('Idempotency-Key'),
  );
};

export const createBooking: RequestHandler<
  ParamsDictionary,
  unknown,
  BookingRequest
> = async (request, response) => {
  await sendBooking(response, request.body, request.get('Idempotency-Key'));
};
