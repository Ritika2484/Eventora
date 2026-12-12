import { getPrisma } from '../db.js';

export const maximumAvailableSeats = 2 ** 31 - 1;

export async function addSeatsToEvent(id: string, quantity: number) {
  const prisma = getPrisma();
  const activeEvent = { id, deletedAt: null };
  const [inventory] = await prisma.event.updateManyAndReturn({
    where: {
      ...activeEvent,
      availableSeats: { lte: maximumAvailableSeats - quantity },
    },
    data: { availableSeats: { increment: quantity } },
    select: { id: true, availableSeats: true },
  });
  if (inventory) {
    return { status: 'added', inventory } as const;
  }

  const event = await prisma.event.findUnique({
    where: activeEvent,
    select: { id: true },
  });
  return { status: event ? 'limit-exceeded' : 'not-found' } as const;
}
