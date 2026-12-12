import { z } from 'zod';

export const eventIdSchema = z.uuid();

export const eventCategorySchema = z
  .string()
  .trim()
  .min(1)
  .refine((category) => !category.includes('\0'));

export const eventDateSchema = z.iso
  .datetime({ offset: true })
  .pipe(z.coerce.date());

// Decimal(12, 2) holds up to ten integer digits and two fractional digits.
export const eventPriceSchema = z.string().regex(/^\d{1,10}(?:\.\d{1,2})?$/);
