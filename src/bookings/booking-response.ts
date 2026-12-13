import type { Booking, Event } from '../generated/prisma/client.js';

type BookingDetails = Pick<
  Booking,
  'id' | 'quantity' | 'totalPrice' | 'createdAt'
>;

function serializeBookingDetails({
  id,
  quantity,
  totalPrice,
  createdAt,
}: BookingDetails) {
  return { id, quantity, totalPrice: totalPrice.toFixed(2), createdAt };
}

export function serializeBookingReceipt(
  booking: BookingDetails & Pick<Booking, 'eventId' | 'userId'>,
) {
  return {
    ...serializeBookingDetails(booking),
    eventId: booking.eventId,
    userId: booking.userId,
  };
}

export function serializeBookingHistory(
  booking: BookingDetails & { event: Pick<Event, 'id' | 'title' | 'startsAt'> },
) {
  const { id, title, startsAt } = booking.event;
  return {
    ...serializeBookingDetails(booking),
    event: { id, title, startsAt },
  };
}
