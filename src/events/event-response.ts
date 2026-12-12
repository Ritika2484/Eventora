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

export function serializeEvent({ ticketPrice, ...event }: PublicEvent) {
  return { ...event, ticketPrice: ticketPrice.toFixed(2) };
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
