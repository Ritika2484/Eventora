import { z } from 'zod';
import { eventIdSchema } from '../events/event-fields.validation.js';

export const bookingRequestSchema = z.strictObject({
  eventId: eventIdSchema,
  quantity: z.int32().positive(),
});

export const eventBookingSchema = bookingRequestSchema.omit({ eventId: true });

export const idempotencyKeySchema = z
  .string()
  .regex(/^[!-~]{1,255}$/)
  .optional();

export type BookingRequest = z.infer<typeof bookingRequestSchema>;
export type EventBookingRequest = z.infer<typeof eventBookingSchema>;
