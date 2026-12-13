import { Router } from 'express';
import { requireAdmin } from '../auth/admin.middleware.js';
import { requireAuth } from '../auth/auth.middleware.js';
import { bookEventHandlers } from '../bookings/bookings.js';
import { withErrorMessages } from '../http/errors.js';
import { parseJsonBody } from '../http/json-body.js';
import { validateBody } from '../http/validate-body.js';
import { createEvent } from './event-creation.controller.js';
import { createEventSchema } from './event-creation.validation.js';
import { deleteEvent } from './event-deletion.controller.js';
import { listEvents, searchEvents } from './event-listing.controller.js';
import { addSeats } from './event-seats.controller.js';
import { addSeatsSchema } from './event-seats.validation.js';
import { updateEvent } from './event-update.controller.js';
import { updateEventSchema } from './event-update.validation.js';

export const eventsRouter = Router();

eventsRouter.get('/', requireAuth, listEvents);
eventsRouter.get('/search', requireAuth, searchEvents);
eventsRouter.delete('/:id', requireAuth, requireAdmin, deleteEvent);

eventsRouter.post(
  '/',
  requireAuth,
  requireAdmin,
  withErrorMessages({
    invalidRequest: 'Invalid event request.',
    serverError: 'Event creation failed.',
  }),
  parseJsonBody,
  validateBody(createEventSchema, 'Invalid event details.'),
  createEvent,
);

eventsRouter.put(
  '/:id',
  requireAuth,
  requireAdmin,
  withErrorMessages({
    invalidRequest: 'Invalid event request.',
    serverError: 'Event update failed.',
  }),
  parseJsonBody,
  validateBody(updateEventSchema, 'Invalid event details.'),
  updateEvent,
);

eventsRouter.post(
  '/:id/add-seats',
  requireAuth,
  requireAdmin,
  withErrorMessages({
    invalidRequest: 'Invalid seat request.',
    serverError: 'Seat addition failed.',
  }),
  parseJsonBody,
  validateBody(addSeatsSchema, 'Invalid seat quantity.'),
  addSeats,
);

eventsRouter.post('/:id/book', ...bookEventHandlers);
