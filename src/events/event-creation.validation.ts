import { z } from 'zod';

export const createEventSchema = z.strictObject({
  code: z.string().trim().min(1),
  title: z.string().trim().min(1),
  venue: z.string().trim().min(1).optional(),
  startsAt: z.iso.datetime({ offset: true }).pipe(z.coerce.date()),
  availableSeats: z.int32().min(0),
  // Decimal(12, 2) holds up to ten integer digits and two fractional digits.
  ticketPrice: z.string().regex(/^\d{1,10}(?:\.\d{1,2})?$/),
});

export type CreateEventInput = z.infer<typeof createEventSchema>;
