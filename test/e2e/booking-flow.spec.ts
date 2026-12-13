import { expect, type APIRequestContext } from '@playwright/test';
import { test } from './fixtures.js';

type EventResponse = {
  id: string;
  code: string;
  title: string;
  startsAt: string;
  ticketPrice: string;
  availableSeats: number;
};

type BookingResponse = {
  availableSeats: number;
  booking: {
    id: string;
    eventId: string;
    userId: string;
    quantity: number;
    totalPrice: string;
    createdAt: string;
  };
};

async function authenticate(
  request: APIRequestContext,
  credentials: { email: string; password: string },
) {
  const session = await request.post('/api/auth/login', { data: credentials });
  await expect(session).toBeOK();
  const { token } = (await session.json()) as { token: string };
  return { Authorization: `Bearer ${token}` };
}

async function readAvailableSeats(
  request: APIRequestContext,
  headers: Record<string, string>,
  { id, category }: { id: string; category: string },
) {
  const listing = await request.get('/api/events', {
    headers,
    params: { category },
  });
  await expect(listing).toBeOK();
  const events = (await listing.json()) as EventResponse[];
  return events.find((event) => event.id === id)?.availableSeats;
}

test('discovers upcoming events and applies venue search, category, date and price filters together', async ({
  request,
  fixtures: { attendee, event, eventIds, upcomingEvents },
}) => {
  const headers = await authenticate(request, attendee);
  const listing = await request.get('/api/events', { headers });
  await expect(listing).toBeOK();
  const listed = (await listing.json()) as EventResponse[];
  const expected = upcomingEvents.map(
    ({ id, code, title, startsAt, ticketPrice, availableSeats }) => ({
      id,
      code,
      title,
      startsAt: startsAt.toISOString(),
      ticketPrice,
      availableSeats,
    }),
  );
  expect(listed.filter(({ id }) => eventIds.includes(id))).toEqual(expected);

  const search = await request.get('/api/events/search', {
    headers,
    params: {
      search: 'rIvErSiDe HaLl',
      category: event.category,
      startDate: '2099-06-14T00:00:00.000Z',
      endDate: '2099-06-16T00:00:00.000Z',
      minPrice: '20.00',
      maxPrice: '30.00',
    },
  });
  await expect(search).toBeOK();
  const matches = (await search.json()) as EventResponse[];
  expect(matches).toEqual(expected.filter(({ id }) => id === event.id));
});

test('books tickets, views booking history and cancels while verifying persisted seat availability', async ({
  request,
  fixtures: { attendee, event },
}) => {
  const headers = await authenticate(request, attendee);
  const quantity = 3;
  const remainingSeats = event.availableSeats - quantity;
  expect(await readAvailableSeats(request, headers, event)).toBe(
    event.availableSeats,
  );

  const book = await request.post(`/api/events/${event.id}/book`, {
    headers,
    data: { quantity },
  });
  expect(book.status()).toBe(201);
  const receipt = (await book.json()) as BookingResponse;
  expect(receipt).toMatchObject({
    availableSeats: remainingSeats,
    booking: { eventId: event.id, quantity, totalPrice: '75.00' },
  });
  expect(await readAvailableSeats(request, headers, event)).toBe(
    remainingSeats,
  );

  const history = await request.get('/api/bookings/me', { headers });
  await expect(history).toBeOK();
  const entries = (await history.json()) as unknown[];
  expect(entries).toHaveLength(2);
  expect(entries).toContainEqual({
    id: receipt.booking.id,
    quantity,
    totalPrice: '75.00',
    createdAt: receipt.booking.createdAt,
    event: {
      id: event.id,
      title: event.title,
      startsAt: event.startsAt.toISOString(),
    },
  });

  const cancellation = await request.post(
    `/api/bookings/${receipt.booking.id}/cancel`,
    { headers },
  );
  expect(cancellation.status()).toBe(200);
  expect((await cancellation.json()) as unknown).toEqual({
    booking: { ...receipt.booking, status: 'CANCELLED' },
    availableSeats: event.availableSeats,
  });
  expect(await readAvailableSeats(request, headers, event)).toBe(
    event.availableSeats,
  );

  const retainedHistory = await request.get('/api/bookings/me', { headers });
  await expect(retainedHistory).toBeOK();
  expect((await retainedHistory.json()) as unknown).toEqual(entries);
});
