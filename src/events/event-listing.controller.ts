import type { RequestHandler } from 'express';
import { findUpcomingEvents } from './event-listing.service.js';
import { serializeEvent } from './event-response.js';

export const listEvents: RequestHandler = async (_request, response) => {
  const events = await findUpcomingEvents();
  response.json(events.map(serializeEvent));
};
