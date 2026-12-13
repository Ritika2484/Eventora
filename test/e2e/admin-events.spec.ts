import { randomUUID } from 'node:crypto';
import { expect } from '@playwright/test';
import { authenticateAttendee, listEvents, type EventResponse } from './api.js';
import { test } from './fixtures.js';

function eventInput() {
  return {
    code: `E2E-ADMIN-${randomUUID()}`,
    title: 'Evening Concert',
    startsAt: '2099-07-10T18:00:00.000Z',
    ticketPrice: '29.50',
    availableSeats: 12,
  };
}

test('an administrator signs in and can create, edit, add seats to and delete an event', async ({
  page,
  request,
  fixtures: { administrator },
}) => {
  const headers = await test.step('Sign in as the administrator', async () => {
    await page.goto('/login');
    await page.getByLabel('Email address').fill(administrator.email);
    await page.getByLabel('Password').fill(administrator.password);
    const login = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === '/api/auth/login' &&
        response.request().method() === 'POST',
    );
    await page.getByRole('button', { name: 'Sign in' }).click();

    const response = await login;
    expect(response.status()).toBe(200);
    const session = (await response.json()) as {
      token: string;
      user: { email: string; role: string };
    };
    expect(session.user).toMatchObject({
      email: administrator.email,
      role: 'ADMIN',
    });
    await expect(page).toHaveURL(/\/events$/);
    await expect(page.getByRole('status')).toHaveText(
      `Signed in as ${administrator.email}.`,
    );
    return { Authorization: `Bearer ${session.token}` };
  });

  const created = await test.step('Create an upcoming event', async () => {
    const data = eventInput();
    const response = await request.post('/api/events', { headers, data });
    expect(response.status()).toBe(201);
    const event = (await response.json()) as EventResponse;
    expect(event).toEqual({ ...data, id: event.id });
    return event;
  });

  const eventPath = `/api/events/${created.id}`;
  const edited = await test.step('Edit the event title and price', async () => {
    const data = { title: 'Evening Concert Encore', ticketPrice: '34.50' };
    const response = await request.put(eventPath, { headers, data });
    expect(response.status()).toBe(200);
    const event = (await response.json()) as EventResponse;
    expect(event).toEqual({ ...created, ...data });
    return event;
  });

  await test.step('Add seats and verify the published event', async () => {
    const quantity = 5;
    const availableSeats = edited.availableSeats + quantity;
    const response = await request.post(`${eventPath}/add-seats`, {
      headers,
      data: { quantity },
    });
    expect(response.status()).toBe(200);
    expect((await response.json()) as unknown).toEqual({
      id: created.id,
      availableSeats,
    });

    const events = await listEvents(request, headers);
    expect(events.find(({ id }) => id === created.id)).toEqual({
      ...edited,
      availableSeats,
    });
  });

  await test.step('Delete the event and verify it disappears from discovery', async () => {
    const response = await request.delete(eventPath, { headers });
    expect(response.status()).toBe(204);
    expect(await response.text()).toBe('');

    const events = await listEvents(request, headers);
    expect(events.some(({ id }) => id === created.id)).toBe(false);
  });
});

test('a signed-in attendee cannot create, edit, add seats to or delete events', async ({
  request,
  fixtures: { attendee, event },
}) => {
  const headers = await authenticateAttendee(request, attendee);
  const eventPath = `/api/events/${event.id}`;
  const newEvent = eventInput();
  const attempts = [
    { method: 'POST', path: '/api/events', data: newEvent },
    {
      method: 'PUT',
      path: eventPath,
      data: { title: 'Forbidden edit', ticketPrice: '99.00' },
    },
    { method: 'POST', path: `${eventPath}/add-seats`, data: { quantity: 5 } },
    { method: 'DELETE', path: eventPath },
  ];

  for (const { method, path, data } of attempts) {
    await test.step(`Deny ${method} ${path}`, async () => {
      const response = await request.fetch(path, { method, headers, data });
      expect.soft(response.status()).toBe(403);
    });
  }

  const events = await listEvents(request, headers);
  expect(events.some(({ code }) => code === newEvent.code)).toBe(false);
  expect(events.find(({ id }) => id === event.id)).toEqual({
    id: event.id,
    code: event.code,
    title: event.title,
    startsAt: event.startsAt.toISOString(),
    ticketPrice: event.ticketPrice,
    availableSeats: event.availableSeats,
  });
});
