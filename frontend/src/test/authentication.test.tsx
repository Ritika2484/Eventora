import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { afterEach, expect, it } from 'vitest';
import { AppProviders } from '../app/AppProviders';
import { server } from './server';

const user = {
  id: 'a522d285-5b4e-4eb4-92ac-bc6a6692c46d',
  email: 'attendee@example.test',
  role: 'USER',
};
const credentials = { email: user.email, password: 'eventora-test-password' };

function accessToken() {
  const encode = (value: object) =>
    btoa(JSON.stringify(value))
      .replaceAll('+', '-')
      .replaceAll('/', '_')
      .replace(/=+$/, '');

  return [
    encode({ alg: 'HS256', typ: 'JWT' }),
    encode({ sub: user.id, exp: Math.floor(Date.now() / 1000) + 3600 }),
    'eventora-test-signature',
  ].join('.');
}

function renderAt(path: '/login' | '/register') {
  window.history.replaceState(null, '', path);
  render(<AppProviders />);
}

function fillCredentials(password = credentials.password) {
  fireEvent.change(screen.getByRole('textbox', { name: /email/i }), {
    target: { value: credentials.email },
  });
  fireEvent.change(screen.getByLabelText('Password'), {
    target: { value: password },
  });
}

afterEach(() => {
  window.history.replaceState(null, '', '/');
  window.localStorage.clear();
  window.sessionStorage.clear();
});

it('signs in with one request even when the submit button is pressed twice', async () => {
  const requests: unknown[] = [];
  let releaseResponse!: () => void;
  const pendingResponse = new Promise<void>((resolve) => {
    releaseResponse = resolve;
  });
  server.use(
    http.post('*/api/auth/login', async ({ request }) => {
      requests.push(await request.json());
      await pendingResponse;
      return HttpResponse.json({ token: accessToken(), user });
    }),
    http.get('*/api/events', () =>
      HttpResponse.json({ events: [], hasMore: false }),
    ),
  );

  renderAt('/login');
  fillCredentials();
  const submit = screen.getByRole('button', { name: 'Sign in' });

  try {
    fireEvent.click(submit);
    fireEvent.click(submit);
    await waitFor(() => {
      expect(requests).toHaveLength(1);
      expect(submit).toBeDisabled();
    });
  } finally {
    releaseResponse();
  }

  await waitFor(() => expect(window.location.pathname).toBe('/events'));
  expect(requests).toEqual([credentials]);
});

it('shows rejected credentials and lets the user try again', async () => {
  const requests: unknown[] = [];
  server.use(
    http.post('*/api/auth/login', async ({ request }) => {
      requests.push(await request.json());
      return HttpResponse.json(
        { error: 'Invalid credentials.' },
        { status: 401 },
      );
    }),
  );

  renderAt('/login');
  fillCredentials();
  const submit = screen.getByRole('button', { name: 'Sign in' });
  fireEvent.click(submit);

  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Invalid credentials.',
  );
  expect(submit).toBeEnabled();
  expect(window.location.pathname).toBe('/login');
  expect(requests).toEqual([credentials]);
});

it('registers a normal account in one request and sends the user to sign in', async () => {
  const requests: unknown[] = [];
  server.use(
    http.post('*/api/auth/register', async ({ request }) => {
      requests.push(await request.json());
      return HttpResponse.json(user, { status: 201 });
    }),
  );

  renderAt('/register');
  fillCredentials();
  fireEvent.click(screen.getByRole('button', { name: 'Create account' }));

  await waitFor(() => expect(window.location.pathname).toBe('/login'));
  expect(await screen.findByRole('status')).toHaveTextContent(
    /account created/i,
  );
  expect(requests).toEqual([credentials]);
});

it('rejects a weak registration password before sending a request', async () => {
  const requests: unknown[] = [];
  server.use(
    http.post('*/api/auth/register', async ({ request }) => {
      requests.push(await request.json());
      return HttpResponse.json(user, { status: 201 });
    }),
  );

  renderAt('/register');
  fillCredentials('short');
  fireEvent.click(screen.getByRole('button', { name: 'Create account' }));

  expect(await screen.findByRole('alert')).toHaveTextContent(
    /at least 12 characters/i,
  );
  expect(requests).toHaveLength(0);
  expect(window.location.pathname).toBe('/register');
});
