import { getPrisma } from '../db.js';
import { maximumAvailableSeats } from '../events/event-seats.service.js';
import { Prisma } from '../generated/prisma/client.js';
import { BookingStatus } from '../generated/prisma/enums.js';

const maximumBookingTotal = new Prisma.Decimal('9999999999.99');
const bookingRecordSelect = {
  id: true,
  eventId: true,
  userId: true,
  quantity: true,
  totalPrice: true,
  createdAt: true,
} satisfies Prisma.BookingSelect;
const bookingTransactionOptions = {
  // PostgreSQL rechecks the update predicates after a competing writer commits.
  isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
} as const;

class BookingTotalLimitError extends Error {}

class BookingCancellationError extends Error {
  constructor(
    readonly reason:
      'quantity-unavailable' | 'seat-limit' | 'started' | 'unscheduled',
  ) {
    super(reason);
  }
}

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
    .$transaction(async (transaction) => {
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
        select: bookingRecordSelect,
      });
      return {
        status: 'booked',
        booking,
        availableSeats: event.availableSeats,
      } as const;
    }, bookingTransactionOptions)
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

export async function cancelBooking(bookingId: string, userId: string) {
  const prisma = getPrisma();
  const ownedBooking = { id: bookingId, userId };
  const result = await prisma
    .$transaction(async (transaction) => {
      const [booking] = await transaction.booking.updateManyAndReturn({
        where: { ...ownedBooking, status: BookingStatus.CONFIRMED },
        data: { status: BookingStatus.CANCELLED },
        select: { ...bookingRecordSelect, status: true },
      });
      if (!booking) {
        return { status: 'not-cancelled' } as const;
      }

      const { quantity } = booking;
      if (quantity === null) {
        throw new BookingCancellationError('quantity-unavailable');
      }

      const [event] = await transaction.event.updateManyAndReturn({
        where: {
          id: booking.eventId,
          availableSeats: { lte: maximumAvailableSeats - quantity },
        },
        data: { availableSeats: { increment: quantity } },
        select: { availableSeats: true, startsAt: true },
      });
      if (!event) {
        throw new BookingCancellationError('seat-limit');
      }

      // Check the start time with the event row locked by the update.
      if (event.startsAt === null) {
        throw new BookingCancellationError('unscheduled');
      }
      if (event.startsAt <= new Date()) {
        throw new BookingCancellationError('started');
      }

      return {
        status: 'cancelled',
        booking,
        availableSeats: event.availableSeats,
      } as const;
    }, bookingTransactionOptions)
    .catch((error: unknown) => {
      if (error instanceof BookingCancellationError) {
        return { status: error.reason } as const;
      }
      throw error;
    });

  if (result.status !== 'not-cancelled') {
    return result;
  }

  const booking = await prisma.booking.findUnique({
    where: ownedBooking,
    select: { id: true },
  });
  return { status: booking ? 'already-cancelled' : 'not-found' } as const;
}
