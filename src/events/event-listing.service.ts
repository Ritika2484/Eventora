import { getPrisma } from '../db.js';
import type { EventPagination } from './event-listing.validation.js';
import { publicEventSelect } from './event-response.js';

type EventListingOptions = {
  pagination?: EventPagination;
  search?: string;
};

export function findUpcomingEvents({
  pagination,
  search,
}: EventListingOptions = {}) {
  const match =
    search === undefined
      ? undefined
      : {
          contains: search.replace(/[\\%_]/g, '\\$&'),
          mode: 'insensitive' as const,
        };

  return getPrisma().event.findMany({
    where: {
      startsAt: { gte: new Date() },
      deletedAt: null,
      ...(match && { OR: [{ title: match }, { venue: match }] }),
    },
    orderBy: [{ startsAt: 'asc' }, { id: 'asc' }],
    select: publicEventSelect,
    ...(pagination && { skip: pagination.offset, take: pagination.limit + 1 }),
  });
}
