import { getPrisma } from '../db.js';
import { maximumAvailableSeats } from '../events/event-seats.service.js';
import { Prisma } from '../generated/prisma/client.js';
import { BookingStatus } from '../generated/prisma/enums.js';
import type { Pagination } from '../http/pagination.js';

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

export async function findBookingsForUser(
  userId: string,
  { offset, limit }: Pagination,
) {
  const rows = await getPrisma().$queryRaw<
    {
      id: string;
      quantity: number | null;
      totalPrice: Prisma.Decimal;
      createdAt: Date;
      eventId: string;
      title: string | null;
      startsAt: Date | null;
    }[]
  >`
    SELECT booking."id", booking."quantity", booking."total_price" AS "totalPrice",
           booking."created_at" AS "createdAt", event."id" AS "eventId",
           event."title", event."starts_at" AS "startsAt"
    FROM "bookings" AS booking
    JOIN "events" AS event ON event."id" = booking."event_id"
    WHERE booking."user_id" = ${userId}::uuid
    ORDER BY booking."created_at" DESC, booking."id" DESC
    LIMIT ${limit} OFFSET ${offset}
  `;

  return rows.map(({ eventId, title, startsAt, ...booking }) => ({
    ...booking,
    event: { id: eventId, title, startsAt },
  }));
}

async function findBookingForKey(
  transaction: Prisma.TransactionClient,
  userId: string,
  key: string,
) {
  const lockKey = `booking:${userId.toLowerCase()}:${key}`;
  // A concurrent retry waits here until the first transaction commits or rolls back.
  await transaction.$queryRaw`
    SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))
  `;
  return transaction.bookingIdempotency.findUnique({
    where: { userId_key: { userId, key } },
    select: { availableSeats: true, booking: { select: bookingRecordSelect } },
  });
}

export async function reserveTickets(
  eventId: string,
  userId: string,
  quantity: number,
  idempotencyKey?: string,
) {
  const prisma = getPrisma();
  const activeEvent = { id: eventId, deletedAt: null };
  const result = await prisma
    .$transaction(async (transaction) => {
      if (idempotencyKey !== undefined) {
        const replay = await findBookingForKey(
          transaction,
          userId,
          idempotencyKey,
        );
        if (replay) {
          if (
            replay.booking.userId !== userId.toLowerCase() ||
            replay.booking.eventId !== eventId.toLowerCase() ||
            replay.booking.quantity !== quantity
          ) {
            return { status: 'idempotency-conflict' } as const;
          }
          return { status: 'booked', ...replay } as const;
        }
      }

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
      if (idempotencyKey !== undefined) {
        await transaction.bookingIdempotency.create({
          data: {
            userId: booking.userId,
            key: idempotencyKey,
            bookingId: booking.id,
            availableSeats: event.availableSeats,
          },
          select: { bookingId: true },
        });
      }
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
  const result = await prisma.$transaction(async (transaction) => {
    // Lock the event first, as in ticket reservations.
    const [reservation] = await transaction.$queryRaw<
      {
        eventId: string;
        quantity: number | null;
        availableSeats: number;
        startsAt: Date | null;
      }[]
    >`
      SELECT booking."event_id" AS "eventId", booking."quantity",
             event."available_seats" AS "availableSeats", event."starts_at" AS "startsAt"
      FROM "bookings" AS booking
      JOIN "events" AS event ON event."id" = booking."event_id"
      WHERE booking."id" = ${bookingId}::uuid
        AND booking."user_id" = ${userId}::uuid
        AND booking."status" = ${BookingStatus.CONFIRMED}::"booking_status"
      FOR NO KEY UPDATE OF event
    `;
    if (!reservation) {
      return { status: 'not-cancelled' } as const;
    }

    const { eventId, quantity, availableSeats, startsAt } = reservation;
    if (quantity === null) {
      return { status: 'quantity-unavailable' } as const;
    }
    if (availableSeats > maximumAvailableSeats - quantity) {
      return { status: 'seat-limit' } as const;
    }
    if (startsAt === null) {
      return { status: 'unscheduled' } as const;
    }
    // Evaluate the cutoff after any wait for the event row lock.
    if (startsAt <= new Date()) {
      return { status: 'started' } as const;
    }

    const [booking] = await transaction.booking.updateManyAndReturn({
      where: {
        ...ownedBooking,
        eventId,
        quantity,
        status: BookingStatus.CONFIRMED,
      },
      data: { status: BookingStatus.CANCELLED },
      select: { ...bookingRecordSelect, status: true },
    });
    if (!booking) {
      return { status: 'not-cancelled' } as const;
    }

    const event = await transaction.event.update({
      where: { id: eventId },
      data: { availableSeats: { increment: quantity } },
      select: { availableSeats: true },
    });
    return {
      status: 'cancelled',
      booking,
      availableSeats: event.availableSeats,
    } as const;
  }, bookingTransactionOptions);

  if (result.status !== 'not-cancelled') {
    return result;
  }

  const booking = await prisma.booking.findUnique({
    where: ownedBooking,
    select: { status: true },
  });
  if (!booking) {
    return { status: 'not-found' } as const;
  }
  return {
    status:
      booking.status === BookingStatus.CANCELLED
        ? 'already-cancelled'
        : 'booking-changed',
  } as const;
}
