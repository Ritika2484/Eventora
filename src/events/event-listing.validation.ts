import { z } from 'zod';
import { Prisma } from '../generated/prisma/client.js';
import {
  eventCategorySchema,
  eventDateSchema,
  eventPriceSchema,
} from './event-fields.validation.js';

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
