import { z } from 'zod';
import { eventIdSchema } from '../events/event-fields.validation.js';

export const bookingRequestSchema = z.strictObject({
  eventId: eventIdSchema,
  quantity: z.int32().positive(),
});
