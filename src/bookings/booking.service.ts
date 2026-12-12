import { getPrisma } from '../db.js';
import { Prisma } from '../generated/prisma/client.js';

const maximumBookingTotal = new Prisma.Decimal('9999999999.99');

class BookingTotalLimitError extends Error {}

export async function reserveTickets(
  eventId: string,
  userId: string,
  quantity: number,
) {
  try {
    return await getPrisma().$transaction(async (transaction) => {
      const activeEvent = { id: eventId, deletedAt: null };
      const [event] = await transaction.event.updateManyAndReturn({
        where: { ...activeEvent, availableSeats: { gte: quantity } },
        data: { availableSeats: { decrement: quantity } },
        select: { availableSeats: true, ticketPrice: true },
      });

      if (!event) {
        const existingEvent = await transaction.event.findUnique({
          where: activeEvent,
          select: { id: true },
        });
        return {
          status: existingEvent ? 'insufficient-seats' : 'not-found',
        } as const;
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
    });
  } catch (error) {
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
  }
}
