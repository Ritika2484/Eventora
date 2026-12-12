import type { RequestHandler } from 'express';
import { sendError } from '../http/errors.js';
import { softDeleteEvent } from './event-deletion.service.js';
import { eventIdSchema } from './event-fields.validation.js';

export const deleteEvent: RequestHandler = async (request, response) => {
  const id = eventIdSchema.safeParse(request.params.id);
  if (!id.success) {
    return sendError(response, 400, 'Invalid event ID.');
  }

  if (!(await softDeleteEvent(id.data))) {
    return sendError(response, 404, 'Event not found.');
  }

  response.status(204).end();
};
