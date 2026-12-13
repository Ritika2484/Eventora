import { z } from 'zod';
import {
  eventDateSchema,
  eventPriceSchema,
  eventTextSchema,
} from './event-fields.validation.js';

export const createEventSchema = z.strictObject({
  code: eventTextSchema,
  title: eventTextSchema,
  venue: eventTextSchema.optional(),
  category: eventTextSchema.optional(),
  startsAt: eventDateSchema,
  availableSeats: z.int32().min(0),
  ticketPrice: eventPriceSchema,
});

export type CreateEventInput = z.infer<typeof createEventSchema>;
