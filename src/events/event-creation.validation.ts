import { z } from 'zod';
import {
  eventCategorySchema,
  eventDateSchema,
  eventPriceSchema,
} from './event-fields.validation.js';

export const createEventSchema = z.strictObject({
  code: z.string().trim().min(1),
  title: z.string().trim().min(1),
  venue: z.string().trim().min(1).optional(),
  category: eventCategorySchema.optional(),
  startsAt: eventDateSchema,
  availableSeats: z.int32().min(0),
  ticketPrice: eventPriceSchema,
});

export type CreateEventInput = z.infer<typeof createEventSchema>;
