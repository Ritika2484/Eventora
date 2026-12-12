import type { RequestHandler } from 'express';
import { sendError } from '../http/errors.js';
import { findUpcomingEvents } from './event-listing.service.js';
import { eventPaginationSchema } from './event-listing.validation.js';
import { serializeEvent } from './event-response.js';

export const listEvents: RequestHandler = async (request, response) => {
  const { page, limit } = request.query;
  if (page === undefined && limit === undefined) {
    const events = await findUpcomingEvents();
    response.json(events.map(serializeEvent));
    return;
  }

  const pagination = eventPaginationSchema.safeParse({ page, limit });
  if (!pagination.success) {
    return sendError(response, 400, 'Invalid event pagination.');
  }

  const events = await findUpcomingEvents(pagination.data);
  const pageSize = pagination.data.limit;
  response.json({
    events: events.slice(0, pageSize).map(serializeEvent),
    hasMore: events.length > pageSize,
  });
};
