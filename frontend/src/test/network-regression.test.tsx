import { StrictMode } from 'react';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AppProviders } from '../app/AppProviders';
import { server } from './server';

const user = {
  id: '66388aa9-a018-4936-ae98-25e2165e3900',
  email: 'network-attendee@example.test',
  role: 'USER',
};
const event = {
  id: '7cc4a192-c29b-450c-ae57-398bb452a590',
  code: 'RIVER-JAZZ',
  title: 'Riverside Jazz Night',
  venue: 'Riverside Hall',
  category: 'Music',
  startsAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
  ticketPrice: '24.50',
  availableSeats: 10,
};
const booking = {
  id: '049afd1d-9f4f-4ac5-a386-75cc142c8ebc',
  eventId: event.id,
  userId: user.id,
  quantity: 2,
  totalPrice: '49.00',
  createdAt: new Date().toISOString(),
};
const historyRecord = {
  id: booking.id,
  quantity: booking.quantity,
  totalPrice: booking.totalPrice,
  createdAt: booking.createdAt,
  status: 'CONFIRMED',
  event: { id: event.id, title: event.title, startsAt: event.startsAt },
};
const loginCall = 'POST /api/auth/login';
const eventsCall = 'GET /api/events';
const searchCall = 'GET /api/events/search';
const historyCall = 'GET /api/bookings/me';

const requests: { method: string; url: URL; signal: AbortSignal }[] = [];

function recordRequest({ request }: { request: Request }) {
  const url = new URL(request.url);
  if (url.pathname.startsWith('/api/')) {
    requests.push({ method: request.method, url, signal: request.signal });
  }
}

function calls() {
  return requests.map(({ method, url }) => `${method} ${url.pathname}`);
}

function searchRequests() {
  return requests.filter(({ url }) => url.pathname === '/api/events/search');
}

function pauseResponse() {
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { pending, release };
}

function tokenForUser() {
  const encode = (value: object) =>
    btoa(JSON.stringify(value))
      .replaceAll('+', '-')
      .replaceAll('/', '_')
      .replace(/=+$/, '');
  return [
    encode({ alg: 'HS256', typ: 'JWT' }),
    encode({ sub: user.id, exp: Math.floor(Date.now() / 1000) + 3600 }),
    'test-signature',
  ].join('.');
}

beforeEach(() => {
  requests.length = 0;
  window.history.replaceState(null, '', '/login');
  server.events.on('request:start', recordRequest);
  server.use(
    http.post('*/api/auth/login', () =>
      HttpResponse.json({ token: tokenForUser(), user }),
    ),
    http.get('*/api/events', () =>
      HttpResponse.json({ events: [event], hasMore: false }),
    ),
    http.get('*/api/bookings/me', () => HttpResponse.json([historyRecord])),
  );
});

afterEach(() => {
  server.events.removeListener('request:start', recordRequest);
  vi.useRealTimers();
  window.history.replaceState(null, '', '/');
  window.localStorage.clear();
  window.sessionStorage.clear();
});

function renderApp() {
  render(
    <StrictMode>
      <AppProviders />
    </StrictMode>,
  );
}

async function signIn() {
  renderApp();
  fireEvent.change(screen.getByRole('textbox', { name: /email/i }), {
    target: { value: user.email },
  });
  fireEvent.change(screen.getByLabelText('Password'), {
    target: { value: 'eventora-network-test-password' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
  await waitFor(() => expect(window.location.pathname).toBe('/events'));
}

async function openBookings() {
  fireEvent.click(await screen.findByRole('link', { name: /my bookings/i }));
  await screen.findByRole('heading', { name: /my bookings/i });
}

async function openEvents() {
  fireEvent.click(screen.getByRole('link', { name: /^events$/i }));
  await waitFor(() => expect(window.location.pathname).toBe('/events'));
  await screen.findByText(event.title);
}

async function submitTwice(button: HTMLElement, release: () => void) {
  try {
    fireEvent.click(button);
    fireEvent.click(button);
    await waitFor(() => expect(button).toBeDisabled());
  } finally {
    release();
  }
}

it('moves between public auth pages without API requests', async () => {
  renderApp();
  fireEvent.click(screen.getByRole('link', { name: /create an account/i }));
  expect(
    screen.getByRole('heading', { name: /create your account/i }),
  ).toBeVisible();
  fireEvent.click(screen.getByRole('link', { name: 'Sign in' }));
  expect(screen.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await act(() => Promise.resolve());
  expect(calls()).toEqual([]);
});

it('loads bookings on demand and reuses fresh data on route revisits', async () => {
  await signIn();
  await screen.findByText(event.title);
  expect(calls()).toEqual([loginCall, eventsCall]);

  await openBookings();
  await screen.findByText(event.title);
  expect(calls()).toEqual([loginCall, eventsCall, historyCall]);

  await openEvents();
  await openBookings();
  await screen.findByText(event.title);
  await act(() => Promise.resolve());
  expect(calls()).toEqual([loginCall, eventsCall, historyCall]);
});

it('sends only the final search term after 350 ms of inactivity', async () => {
  server.use(
    http.get('*/api/events/search', () =>
      HttpResponse.json({ events: [event], hasMore: false }),
    ),
  );
  await signIn();
  const search = await screen.findByRole('searchbox', { name: /search/i });
  await screen.findByText(event.title);

  vi.useFakeTimers();
  try {
    fireEvent.change(search, { target: { value: 'j' } });
    await act(() => vi.advanceTimersByTimeAsync(100));
    fireEvent.change(search, { target: { value: 'jaz' } });
    await act(() => vi.advanceTimersByTimeAsync(100));
    fireEvent.change(search, { target: { value: 'jazz' } });
    await act(() => vi.advanceTimersByTimeAsync(349));
    expect(calls()).toEqual([loginCall, eventsCall]);
    await act(() => vi.advanceTimersByTimeAsync(1));
  } finally {
    vi.useRealTimers();
  }

  await waitFor(() =>
    expect(calls()).toEqual([loginCall, eventsCall, searchCall]),
  );
  expect(searchRequests()[0].url.searchParams.get('search')).toBe('jazz');
});

it('aborts an in-flight search when the next query starts', async () => {
  const oldResponse = pauseResponse();
  const newestTitle = 'Folk Night';
  server.use(
    http.get('*/api/events/search', async ({ request }) => {
      const term = new URL(request.url).searchParams.get('search');
      if (term === 'jazz') {
        await oldResponse.pending;
        return HttpResponse.json({ events: [event], hasMore: false });
      }
      return HttpResponse.json({
        events: [{ ...event, title: newestTitle }],
        hasMore: false,
      });
    }),
  );

  await signIn();
  const search = await screen.findByRole('searchbox', { name: /search/i });
  await screen.findByText(event.title);
  try {
    fireEvent.change(search, { target: { value: 'jazz' } });
    await waitFor(() => expect(searchRequests()).toHaveLength(1));
    fireEvent.change(search, { target: { value: 'folk' } });
    expect(await screen.findByText(newestTitle)).toBeVisible();
    expect(
      searchRequests().map(({ url }) => url.searchParams.get('search')),
    ).toEqual(['jazz', 'folk']);
    expect(searchRequests()[0].signal.aborted).toBe(true);
    expect(calls()).toEqual([loginCall, eventsCall, searchCall, searchCall]);
  } finally {
    oldResponse.release();
  }
});

it('books with one mutation and updates the displayed seats from its response', async () => {
  const reply = pauseResponse();
  const bodies: unknown[] = [];
  const path = `/api/events/${event.id}/book`;
  server.use(
    http.post(`*${path}`, async ({ request }) => {
      bodies.push(await request.json());
      await reply.pending;
      return HttpResponse.json({ booking, availableSeats: 7 }, { status: 201 });
    }),
  );

  await signIn();
  await screen.findByText(event.title);
  expect(calls()).toEqual([loginCall, eventsCall]);
  fireEvent.click(screen.getByRole('button', { name: /book tickets/i }));
  const dialog = await screen.findByRole('dialog');
  expect(calls()).toEqual([loginCall, eventsCall]);

  const quantity = within(dialog).getByLabelText(/quantity/i);
  fireEvent.change(quantity, { target: { value: '3' } });
  fireEvent.change(quantity, { target: { value: '2' } });
  await act(() => Promise.resolve());
  expect(calls()).toEqual([loginCall, eventsCall]);

  await submitTwice(
    within(dialog).getByRole('button', { name: /confirm booking/i }),
    reply.release,
  );
  expect(await screen.findByText(/\b7\s+(?:seats|available)/i)).toBeVisible();
  expect(dialog).not.toBeInTheDocument();
  await act(() => Promise.resolve());
  expect(bodies).toEqual([{ quantity: 2 }]);
  expect(calls()).toEqual([loginCall, eventsCall, `POST ${path}`]);
});

it('cancels with one mutation and updates history and cached seats', async () => {
  const reply = pauseResponse();
  const path = `/api/bookings/${booking.id}/cancel`;
  server.use(
    http.get('*/api/events', () =>
      HttpResponse.json({
        events: [{ ...event, availableSeats: 8 }],
        hasMore: false,
      }),
    ),
    http.post(`*${path}`, async () => {
      await reply.pending;
      return HttpResponse.json({
        booking: { ...booking, status: 'CANCELLED' },
        availableSeats: 9,
      });
    }),
  );

  await signIn();
  await screen.findByText(event.title);
  await openBookings();
  await screen.findByText(event.title);
  const initialCalls = [loginCall, eventsCall, historyCall];
  expect(calls()).toEqual(initialCalls);

  fireEvent.click(screen.getByRole('button', { name: /cancel booking/i }));
  const dialog = await screen.findByRole('dialog');
  expect(calls()).toEqual(initialCalls);

  await submitTwice(
    within(dialog).getByRole('button', { name: /confirm cancellation/i }),
    reply.release,
  );
  expect(await screen.findByText(/^cancelled$/i)).toBeVisible();
  expect(dialog).not.toBeInTheDocument();
  expect(calls()).toEqual([...initialCalls, `POST ${path}`]);

  await openEvents();
  expect(await screen.findByText(/\b9\s+(?:seats|available)/i)).toBeVisible();
  await act(() => Promise.resolve());
  expect(calls()).toEqual([...initialCalls, `POST ${path}`]);
});
