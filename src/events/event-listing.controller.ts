import type { Request, RequestHandler, Response } from 'express';
import { sendError } from '../http/errors.js';
import { findUpcomingEvents } from './event-listing.service.js';
import {
  eventPaginationSchema,
  eventSearchSchema,
} from './event-listing.validation.js';
import { serializeEvent } from './event-response.js';

async function sendUpcomingEvents(
  request: Request,
  response: Response,
  search?: string,
) {
  const { page, limit } = request.query;
  if (page === undefined && limit === undefined) {
    const events = await findUpcomingEvents({ search });
    response.json(events.map(serializeEvent));
    return;
  }

  const pagination = eventPaginationSchema.safeParse({ page, limit });
  if (!pagination.success) {
    return sendError(response, 400, 'Invalid event pagination.');
  }

  const events = await findUpcomingEvents({
    pagination: pagination.data,
    search,
  });
  const pageSize = pagination.data.limit;
  response.json({
    events: events.slice(0, pageSize).map(serializeEvent),
    hasMore: events.length > pageSize,
  });
}

export const listEvents: RequestHandler = (request, response) =>
  sendUpcomingEvents(request, response);

export const searchEvents: RequestHandler = (request, response) => {
  const search = eventSearchSchema.safeParse(request.query.search);
  if (!search.success) {
    return sendError(response, 400, 'Invalid event search.');
  }

  return sendUpcomingEvents(request, response, search.data);
};
