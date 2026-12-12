import { getPrisma } from '../db.js';
import { Prisma } from '../generated/prisma/client.js';

const maximumBookingTotal = new Prisma.Decimal('9999999999.99');

class BookingTotalLimitError extends Error {}

export function findBookingsForUser(userId: string) {
  return getPrisma().booking.findMany({
    where: { userId },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    select: {
      id: true,
      quantity: true,
      totalPrice: true,
      createdAt: true,
      event: { select: { id: true, title: true, startsAt: true } },
    },
  });
}

export async function reserveTickets(
  eventId: string,
  userId: string,
  quantity: number,
) {
  const prisma = getPrisma();
  const activeEvent = { id: eventId, deletedAt: null };
  const result = await prisma
    .$transaction(
      async (transaction) => {
        const now = new Date();
        const [event] = await transaction.event.updateManyAndReturn({
          where: {
            ...activeEvent,
            startsAt: { gt: now },
            availableSeats: { gte: quantity },
          },
          data: { availableSeats: { decrement: quantity } },
          select: { availableSeats: true, ticketPrice: true },
        });

        if (!event) {
          return { status: 'not-reserved', checkedAt: now } as const;
        }

        const totalPrice = event.ticketPrice.mul(quantity);
        if (totalPrice.gt(maximumBookingTotal)) {
          throw new BookingTotalLimitError();
        }

        const booking = await transaction.booking.create({
          data: { eventId, userId, quantity, totalPrice },
          select: {
            id: true,
            eventId: true,
            userId: true,
            quantity: true,
            totalPrice: true,
            createdAt: true,
          },
        });
        return {
          status: 'booked',
          booking,
          availableSeats: event.availableSeats,
        } as const;
      },
      {
        // PostgreSQL rechecks the update predicates after a competing writer commits.
        isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
      },
    )
    .catch((error: unknown) => {
      if (error instanceof BookingTotalLimitError) {
        return { status: 'total-limit' } as const;
      }
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2003'
      ) {
        // The event stays locked through the insert, so only the user reference can fail.
        return { status: 'missing-user' } as const;
      }
      throw error;
    });

  if (result.status !== 'not-reserved') {
    return result;
  }

  const event = await prisma.event.findUnique({
    where: activeEvent,
    select: { startsAt: true },
  });
  if (!event) {
    return { status: 'not-found' } as const;
  }
  if (!event.startsAt) {
    return { status: 'unscheduled' } as const;
  }
  return {
    status:
      event.startsAt <= result.checkedAt ? 'started' : 'insufficient-seats',
  } as const;
}
