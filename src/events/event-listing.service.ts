import { getPrisma } from '../db.js';
import type { Pagination } from '../http/pagination.js';
import type { EventFilters } from './event-listing.validation.js';
import { publicEventSelect } from './event-response.js';

type EventListingOptions = {
  filters?: EventFilters;
  pagination?: Pagination;
  search?: string;
};

export function findUpcomingEvents({
  filters = {},
  pagination,
  search,
}: EventListingOptions = {}) {
  const { category, startDate, endDate, minPrice, maxPrice } = filters;
  const now = new Date();
  const earliestStart = startDate && startDate > now ? startDate : now;
  const ticketPrice =
    minPrice === undefined && maxPrice === undefined
      ? undefined
      : { gte: minPrice, lte: maxPrice };
  const match =
    search === undefined
      ? undefined
      : {
          contains: search.replace(/[\\%_]/g, '\\$&'),
          mode: 'insensitive' as const,
        };

  return getPrisma().event.findMany({
    where: {
      startsAt: { gte: earliestStart, lte: endDate },
      deletedAt: null,
      category,
      ticketPrice,
      ...(match && { OR: [{ title: match }, { venue: match }] }),
    },
    orderBy: [{ startsAt: 'asc' }, { id: 'asc' }],
    select: publicEventSelect,
    ...(pagination && { skip: pagination.offset, take: pagination.limit + 1 }),
  });
}
