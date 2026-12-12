import { getPrisma } from '../db.js';
import type { EventPagination } from './event-listing.validation.js';
import { publicEventSelect } from './event-response.js';

export function findUpcomingEvents(pagination?: EventPagination) {
  return getPrisma().event.findMany({
    where: { startsAt: { gte: new Date() }, deletedAt: null },
    orderBy: [{ startsAt: 'asc' }, { id: 'asc' }],
    select: publicEventSelect,
    ...(pagination && { skip: pagination.offset, take: pagination.limit + 1 }),
  });
}
