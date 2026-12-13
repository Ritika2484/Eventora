import type { RequestHandler } from 'express';
import type { ParamsDictionary } from 'express-serve-static-core';
import { sendError } from '../http/errors.js';
import { eventIdSchema } from './event-fields.validation.js';
import { addSeatsToEvent } from './event-seats.service.js';
import type { AddSeatsInput } from './event-seats.validation.js';

export const addSeats: RequestHandler<
  ParamsDictionary,
  unknown,
  AddSeatsInput
> = async (request, response) => {
  const id = eventIdSchema.safeParse(request.params.id);
  if (!id.success) {
    return sendError(response, 400, 'Invalid event ID.');
  }

  const result = await addSeatsToEvent(id.data, request.body.quantity);
  switch (result.status) {
    case 'not-found':
      return sendError(response, 404, 'Event not found.');
    case 'limit-exceeded':
      return sendError(response, 409, 'Seat availability limit exceeded.');
    case 'added':
      response.json({
        id: result.inventory.id,
        availableSeats: result.inventory.availableSeats,
      });
  }
};
