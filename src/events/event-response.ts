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
