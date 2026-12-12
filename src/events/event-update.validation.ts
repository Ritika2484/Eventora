import { z } from 'zod';
import { createEventSchema } from './event-creation.validation.js';

export const eventIdSchema = z.uuid();

export const updateEventSchema = createEventSchema
  .omit({ availableSeats: true })
  .partial()
  .refine((changes) => Object.keys(changes).length > 0);

export type UpdateEventInput = z.infer<typeof updateEventSchema>;
