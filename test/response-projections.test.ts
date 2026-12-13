import { expect, it } from 'vitest';
import {
  serializeBookingHistory,
  serializeBookingReceipt,
} from '../src/bookings/booking-response.js';
import { serializeEvent } from '../src/events/event-response.js';
import { Prisma } from '../src/generated/prisma/client.js';

it('serializes only the public event fields from a record with extra data', () => {
  const startsAt = new Date('2027-01-15T18:00:00.000Z');
  const event = {
    id: '7cc4a192-c29b-450c-ae57-398bb452a590',
    code: 'RIVER-JAZZ',
    title: 'Riverside Jazz Night',
    startsAt,
    availableSeats: 10,
    ticketPrice: new Prisma.Decimal('24.5'),
    createdAt: new Date('2026-12-01T00:00:00.000Z'),
    deletedAt: null,
    bookings: [{ userId: '66388aa9-a018-4936-ae98-25e2165e3900' }],
  };

  expect(serializeEvent(event)).toEqual({
    id: event.id,
    code: event.code,
    title: event.title,
    startsAt,
    availableSeats: 10,
    ticketPrice: '24.50',
  });
});

const booking = {
  id: '049afd1d-9f4f-4ac5-a386-75cc142c8ebc',
  eventId: '7cc4a192-c29b-450c-ae57-398bb452a590',
  userId: '66388aa9-a018-4936-ae98-25e2165e3900',
  quantity: 2,
  totalPrice: new Prisma.Decimal('49'),
  createdAt: new Date('2026-12-01T00:00:00.000Z'),
  user: { passwordHash: 'fixture-password-hash' },
};

it('excludes related records from the booking receipt', () => {
  expect(serializeBookingReceipt(booking)).toEqual({
    id: booking.id,
    eventId: booking.eventId,
    userId: booking.userId,
    quantity: 2,
    totalPrice: '49.00',
    createdAt: booking.createdAt,
  });
});

it('limits booking history and its nested event to the public fields', () => {
  const event = {
    id: booking.eventId,
    title: 'Unscheduled event',
    startsAt: null,
    deletedAt: new Date('2026-12-05T00:00:00.000Z'),
    availableSeats: 12,
  };

  expect(
    serializeBookingHistory({ ...booking, quantity: null, event }),
  ).toEqual({
    id: booking.id,
    quantity: null,
    totalPrice: '49.00',
    createdAt: booking.createdAt,
    event: { id: event.id, title: event.title, startsAt: null },
  });
});
