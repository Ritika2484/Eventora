import { getPrisma } from '../db.js';
import { publicEventSelect } from './event-response.js';

export function findUpcomingEvents() {
  return getPrisma().event.findMany({
    where: { startsAt: { gte: new Date() }, deletedAt: null },
    orderBy: [{ startsAt: 'asc' }, { id: 'asc' }],
    select: publicEventSelect,
  });
}
