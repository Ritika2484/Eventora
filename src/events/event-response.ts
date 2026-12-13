import type { Prisma } from '../generated/prisma/client.js';

export const publicEventSelect = {
  id: true,
  code: true,
  title: true,
  startsAt: true,
  availableSeats: true,
  ticketPrice: true,
} satisfies Prisma.EventSelect;

type PublicEvent = Prisma.EventGetPayload<{ select: typeof publicEventSelect }>;

export function serializeEvent(event: PublicEvent) {
  return {
    id: event.id,
    code: event.code,
    title: event.title,
    startsAt: event.startsAt,
    availableSeats: event.availableSeats,
    ticketPrice: event.ticketPrice.toFixed(2),
  };
}

export function serializeEventListing(
  events: readonly PublicEvent[],
  pageSize?: number,
) {
  const page = pageSize === undefined ? events : events.slice(0, pageSize);
  const serialized = page.map(serializeEvent);

  return pageSize === undefined
    ? serialized
    : { events: serialized, hasMore: events.length > pageSize };
}
