import type { Request, RequestHandler, Response } from 'express';
import { sendError } from '../http/errors.js';
import { paginationSchema } from '../http/pagination.js';
import { findUpcomingEvents } from './event-listing.service.js';
import {
  eventFiltersSchema,
  eventSearchSchema,
} from './event-listing.validation.js';
import { serializeEventListing } from './event-response.js';

async function sendUpcomingEvents(
  { page, limit, ...filterQuery }: Request['query'],
  response: Response,
  search?: string,
) {
  const filters = eventFiltersSchema.safeParse(filterQuery);
  if (!filters.success) {
    return sendError(response, 400, 'Invalid event filters.');
  }

  const pagination =
    page === undefined && limit === undefined
      ? undefined
      : paginationSchema.safeParse({ page, limit });
  if (pagination?.success === false) {
    return sendError(response, 400, 'Invalid event pagination.');
  }

  const pageOptions = pagination?.data;
  const events = await findUpcomingEvents({
    filters: filters.data,
    pagination: pageOptions,
    search,
  });
  response.json(serializeEventListing(events, pageOptions?.limit));
}

export const listEvents: RequestHandler = (request, response) =>
  sendUpcomingEvents(request.query, response);

export const searchEvents: RequestHandler = (request, response) => {
  const { search: searchQuery, ...query } = request.query;
  const search = eventSearchSchema.safeParse(searchQuery);
  if (!search.success) {
    return sendError(response, 400, 'Invalid event search.');
  }

  return sendUpcomingEvents(query, response, search.data);
};
