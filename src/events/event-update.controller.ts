import type { RequestHandler } from 'express';
import type { ParamsDictionary } from 'express-serve-static-core';
import { sendError } from '../http/errors.js';
import { eventIdSchema } from './event-fields.validation.js';
import { serializeEvent } from './event-response.js';
import { updateEventById } from './event-update.service.js';
import type { UpdateEventInput } from './event-update.validation.js';

export const updateEvent: RequestHandler<
  ParamsDictionary,
  unknown,
  UpdateEventInput
> = async (request, response) => {
  const id = eventIdSchema.safeParse(request.params.id);
  if (!id.success) {
    return sendError(response, 400, 'Invalid event ID.');
  }

  const result = await updateEventById(id.data, request.body);
  switch (result.status) {
    case 'not-found':
      return sendError(response, 404, 'Event not found.');
    case 'duplicate-code':
      return sendError(
        response,
        409,
        'An event with this code already exists.',
      );
    case 'updated':
      response.json(serializeEvent(result.event));
  }
};
