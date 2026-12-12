import { json, Router } from 'express';
import { requireAdmin } from '../auth/admin.middleware.js';
import { requireAuth } from '../auth/auth.middleware.js';
import { withErrorMessages } from '../http/errors.js';
import { validateBody } from '../http/validate-body.js';
import { createEvent } from './event-creation.controller.js';
import { createEventSchema } from './event-creation.validation.js';
import { listEvents, searchEvents } from './event-listing.controller.js';

export const eventsRouter = Router();

eventsRouter.get('/', requireAuth, listEvents);
eventsRouter.get('/search', requireAuth, searchEvents);

eventsRouter.post(
  '/',
  requireAuth,
  requireAdmin,
  withErrorMessages({
    invalidRequest: 'Invalid event request.',
    serverError: 'Event creation failed.',
  }),
  json(),
  validateBody(createEventSchema, 'Invalid event details.'),
  createEvent,
);
