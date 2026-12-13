import { z } from 'zod';
import { Prisma } from '../generated/prisma/client.js';
import {
  eventDateSchema,
  eventPriceSchema,
  eventTextSchema,
} from './event-fields.validation.js';

export const eventSearchSchema = eventTextSchema.max(256);

const priceBound = eventPriceSchema
  .transform((price) => new Prisma.Decimal(price))
  .optional();

export const eventFiltersSchema = z
  .strictObject({
    category: eventTextSchema.optional(),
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
