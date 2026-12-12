import { z } from 'zod';
import { Prisma } from '../generated/prisma/client.js';
import {
  eventCategorySchema,
  eventDateSchema,
  eventPriceSchema,
} from './event-fields.validation.js';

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

const priceBound = eventPriceSchema
  .transform((price) => new Prisma.Decimal(price))
  .optional();

export const eventFiltersSchema = z
  .object({
    category: eventCategorySchema.optional(),
    startDate: eventDateSchema.optional(),
    endDate: eventDateSchema.optional(),
    minPrice: priceBound,
    maxPrice: priceBound,
  })
  .transform((filters, context) => {
    const { startDate, endDate, minPrice, maxPrice } = filters;
    if (
      startDate !== undefined &&
      endDate !== undefined &&
      startDate > endDate
    ) {
      context.addIssue({ code: 'custom', message: 'Invalid date range.' });
    }
    if (
      minPrice !== undefined &&
      maxPrice !== undefined &&
      minPrice.gt(maxPrice)
    ) {
      context.addIssue({ code: 'custom', message: 'Invalid price range.' });
    }
    return filters;
  });

export type EventFilters = z.infer<typeof eventFiltersSchema>;
