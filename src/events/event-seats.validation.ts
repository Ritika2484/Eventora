import { z } from 'zod';

export const addSeatsSchema = z.strictObject({
  quantity: z.int32().positive(),
});

export type AddSeatsInput = z.infer<typeof addSeatsSchema>;
