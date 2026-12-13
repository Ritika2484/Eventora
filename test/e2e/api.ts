import { expect, type APIRequestContext } from '@playwright/test';

export type EventResponse = {
  id: string;
  code: string;
  title: string;
  startsAt: string;
  ticketPrice: string;
  availableSeats: number;
};

export async function authenticateAttendee(
  request: APIRequestContext,
  credentials: { email: string; password: string },
) {
  const session = await request.post('/api/auth/login', { data: credentials });
  await expect(session).toBeOK();
  const { token, user } = (await session.json()) as {
    token: string;
    user: { email: string; role: string };
  };
  expect(user).toMatchObject({ email: credentials.email, role: 'USER' });
  return { Authorization: `Bearer ${token}` };
}

export async function listEvents(
  request: APIRequestContext,
  headers: Record<string, string>,
  params?: Record<string, string>,
) {
  const listing = await request.get('/api/events', { headers, params });
  await expect(listing).toBeOK();
  return (await listing.json()) as EventResponse[];
}
