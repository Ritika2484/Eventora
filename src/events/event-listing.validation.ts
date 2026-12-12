import { z } from 'zod';

const wholeNumber = z.string().regex(/^\d+$/).transform(Number);

export const eventPaginationSchema = z
  .object({
    page: wholeNumber.pipe(z.int().min(1)).default(1),
    limit: wholeNumber.pipe(z.int().min(1).max(50)).default(20),
  })
  .transform(({ page, limit }) => ({ offset: (page - 1) * limit, limit }))
  .refine(({ offset }) => Number.isSafeInteger(offset));

export type EventPagination = z.infer<typeof eventPaginationSchema>;

export const eventSearchSchema = z
  .string()
  .trim()
  .min(1)
  .refine((search) => !search.includes('\0'));
