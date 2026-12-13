import type { RequestHandler, Response } from 'express';
import type { ParamsDictionary } from 'express-serve-static-core';
import { z } from 'zod';
import { sendUnauthorized } from '../auth/auth-errors.js';
import { eventIdSchema } from '../events/event-fields.validation.js';
import type { Prisma } from '../generated/prisma/client.js';
import { sendError } from '../http/errors.js';
import { paginationSchema } from '../http/pagination.js';
import {
  cancelBooking,
  findBookingsForUser,
  reserveTickets,
} from './booking.service.js';
import type {
  BookingRequest,
  EventBookingRequest,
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

function serializeBooking<Booking extends { totalPrice: Prisma.Decimal }>({
  totalPrice,
  ...booking
}: Booking) {
  return { ...booking, totalPrice: totalPrice.toFixed(2) };
}

async function sendBooking(
  response: Response,
  { eventId, quantity }: BookingRequest,
) {
  const userId = requireBookingUserId(response);
  if (userId === null) {
    return;
  }

  const result = await reserveTickets(eventId, userId, quantity);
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
        booking: serializeBooking(result.booking),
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
  response.json(bookings.map(serializeBooking));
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
        booking: serializeBooking(result.booking),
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

  await sendBooking(response, { ...request.body, eventId: eventId.data });
};

export const createBooking: RequestHandler<
  ParamsDictionary,
  unknown,
  BookingRequest
> = async (request, response) => {
  await sendBooking(response, request.body);
};
