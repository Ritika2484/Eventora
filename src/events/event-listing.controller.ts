import type { Request, RequestHandler, Response } from 'express';
import { sendError } from '../http/errors.js';
import { findUpcomingEvents } from './event-listing.service.js';
import {
  eventFiltersSchema,
  eventPaginationSchema,
  eventSearchSchema,
} from './event-listing.validation.js';
import { serializeEvent } from './event-response.js';

async function sendUpcomingEvents(
  query: Request['query'],
  response: Response,
  search?: string,
) {
  const filters = eventFiltersSchema.safeParse(query);
  if (!filters.success) {
    return sendError(response, 400, 'Invalid event filters.');
  }

  const { page, limit } = query;
  if (page === undefined && limit === undefined) {
    const events = await findUpcomingEvents({ filters: filters.data, search });
    response.json(events.map(serializeEvent));
    return;
  }

  const pagination = eventPaginationSchema.safeParse({ page, limit });
  if (!pagination.success) {
    return sendError(response, 400, 'Invalid event pagination.');
  }

  const events = await findUpcomingEvents({
    filters: filters.data,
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
  sendUpcomingEvents(request.query, response);

export const searchEvents: RequestHandler = (request, response) => {
  const query = request.query;
  const search = eventSearchSchema.safeParse(query.search);
  if (!search.success) {
    return sendError(response, 400, 'Invalid event search.');
  }

  return sendUpcomingEvents(query, response, search.data);
};
