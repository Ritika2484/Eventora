import type { RequestHandler, Response } from 'express';
import type { ParamsDictionary } from 'express-serve-static-core';
import { z } from 'zod';
import { sendUnauthorized } from '../auth/auth-errors.js';
import { eventIdSchema } from '../events/event-fields.validation.js';
import { sendError } from '../http/errors.js';
import { reserveTickets } from './booking.service.js';
import type {
  BookingRequest,
  EventBookingRequest,
} from './booking.validation.js';

const userIdSchema = z.uuid();

export const bookingErrorMessages = {
  invalidRequest: 'Invalid booking request.',
  serverError: 'Booking request failed.',
};

async function sendBooking(
  response: Response,
  eventId: string,
  quantity: number,
) {
  const userId = userIdSchema.safeParse(response.locals.userId);
  if (!userId.success) {
    return sendUnauthorized(response);
  }

  const result = await reserveTickets(eventId, userId.data, quantity);
  switch (result.status) {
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
        booking: {
          ...result.booking,
          totalPrice: result.booking.totalPrice.toFixed(2),
        },
        availableSeats: result.availableSeats,
      });
  }
}

export const bookEvent: RequestHandler<
  ParamsDictionary,
  unknown,
  EventBookingRequest
> = async (request, response) => {
  const eventId = eventIdSchema.safeParse(request.params.id);
  if (!eventId.success) {
    return sendError(response, 400, 'Invalid event ID.');
  }

  await sendBooking(response, eventId.data, request.body.quantity);
};

export const createBooking: RequestHandler<
  ParamsDictionary,
  unknown,
  BookingRequest
> = async (request, response) => {
  const { eventId, quantity } = request.body;
  await sendBooking(response, eventId, quantity);
};
