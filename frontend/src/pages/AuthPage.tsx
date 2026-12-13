import { useMutation } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { ApiError, requestJson } from '../api/client';
import { useAuth } from '../auth/AuthProvider';
import type { AuthSession } from '../auth/AuthProvider';
import { validateCredentials } from '../auth/credentials';
import type { Credentials, FieldError } from '../auth/credentials';

type RequestInput = { credentials: Credentials; signal: AbortSignal };

export function AuthPage({ mode }: { mode: 'login' | 'register' }) {
  const registration = mode === 'register';
  const { setSession } = useAuth();
  const navigate = useNavigate();
  const locationState: unknown = useLocation().state;
  const registrationComplete = !registration && locationState === 'registered';
  const pendingRequest = useRef<AbortController | null>(null);
  const [fieldError, setFieldError] = useState<FieldError | null>(null);
  const [apiError, setApiError] = useState<string | null>(null);

  useEffect(() => () => pendingRequest.current?.abort(), []);

  const submission = useMutation({
    retry: false,
    mutationFn: async ({ credentials, signal }: RequestInput) => {
      const options = { method: 'POST', body: credentials, signal };
      if (registration) {
        await requestJson<AuthSession['user']>('/api/auth/register', options);
        return null;
      }
      return requestJson<AuthSession>('/api/auth/login', options);
    },
  });

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pendingRequest.current) {
      return;
    }

    const form = event.currentTarget;
    const fields = new FormData(form);
    const email = fields.get('email');
    const password = fields.get('password');
    const credentials = {
      email: typeof email === 'string' ? email.trim().toLowerCase() : '',
      password: typeof password === 'string' ? password : '',
    };
    const issue = validateCredentials(credentials, registration);
    setFieldError(issue);
    setApiError(null);
    if (issue) {
      form.querySelector<HTMLInputElement>(`[name="${issue.field}"]`)?.focus();
      return;
    }

    const controller = new AbortController();
    pendingRequest.current = controller;
    try {
      const session = await submission.mutateAsync({
        credentials,
        signal: controller.signal,
      });
      if (controller.signal.aborted) {
        return;
      }
      if (session) {
        setSession(session);
        await navigate('/events', { replace: true });
      } else {
        await navigate('/login', { replace: true, state: 'registered' });
      }
    } catch (error) {
      if (!controller.signal.aborted) {
        setApiError(
          error instanceof ApiError
            ? error.message
            : 'Unable to connect to Eventora. Please try again.',
        );
      }
    } finally {
      pendingRequest.current = null;
    }
  }

  const error = fieldError?.message ?? apiError;
  const submitLabel = registration ? 'Create account' : 'Sign in';
  const pendingLabel = registration ? 'Creating account…' : 'Signing in…';
  const passwordHint = registration ? 'password-hint' : undefined;

  return (
    <main className="grid min-h-dvh place-items-center bg-canvas sm:p-8">
      <div className="grid w-full max-w-6xl overflow-hidden bg-white sm:rounded-3xl sm:border sm:border-edge sm:shadow-xl sm:shadow-ink/5 lg:min-h-[42rem] lg:grid-cols-2">
        <div className="auth-panel relative overflow-hidden px-6 py-6 sm:px-10 sm:py-8">
          <Link
            className="relative z-10 inline-flex items-center gap-3 rounded-lg text-xl font-bold tracking-tight text-white focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white"
            to="/"
          >
            <span className="auth-brand-mark" aria-hidden="true" />
            Eventora
          </Link>
          <div className="auth-illustration hidden lg:grid" aria-hidden="true">
            <div className="auth-ticket auth-ticket-back" />
            <div className="auth-ticket auth-ticket-front">
              <span className="auth-ticket-stub" />
            </div>
          </div>
        </div>

        <section
          className="grid min-w-0 place-items-center px-6 py-12 sm:px-12 sm:py-16"
          aria-labelledby="auth-title"
        >
          <div className="w-full max-w-sm">
            <h1
              id="auth-title"
              className="text-3xl font-bold tracking-tight text-ink sm:text-4xl"
            >
              {registration ? 'Create your account' : 'Sign in'}
            </h1>

            {registrationComplete && (
              <p
                role="status"
                className="mt-5 rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-900"
              >
                Account created. Sign in to continue.
              </p>
            )}

            <form
              className="mt-8 space-y-5"
              noValidate
              aria-busy={submission.isPending}
              onSubmit={(event) => void submit(event)}
            >
              <div className="space-y-2">
                <label
                  className="block text-sm font-semibold"
                  htmlFor="auth-email"
                >
                  Email address
                </label>
                <input
                  className="auth-input"
                  id="auth-email"
                  name="email"
                  type="email"
                  autoComplete={registration ? 'email' : 'username'}
                  aria-invalid={fieldError?.field === 'email'}
                  aria-describedby={
                    fieldError?.field === 'email' ? 'auth-error' : undefined
                  }
                  required
                />
              </div>

              <div className="space-y-2">
                <label
                  className="block text-sm font-semibold"
                  htmlFor="auth-password"
                >
                  Password
                </label>
                <input
                  className="auth-input"
                  id="auth-password"
                  name="password"
                  type="password"
                  autoComplete={
                    registration ? 'new-password' : 'current-password'
                  }
                  aria-invalid={fieldError?.field === 'password'}
                  aria-describedby={
                    fieldError?.field === 'password'
                      ? 'auth-error'
                      : passwordHint
                  }
                  required
                />
                {registration && (
                  <p id="password-hint" className="text-sm text-muted">
                    Use at least 12 characters.
                  </p>
                )}
              </div>

              {error && (
                <p
                  id="auth-error"
                  role="alert"
                  className="rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-900"
                >
                  {error}
                </p>
              )}

              <button
                className="flex min-h-12 w-full items-center justify-center rounded-xl bg-brand px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-brand-hover focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand disabled:cursor-wait disabled:opacity-70"
                type="submit"
                disabled={submission.isPending}
              >
                {submission.isPending ? pendingLabel : submitLabel}
              </button>
            </form>

            <p className="mt-7 text-sm text-muted">
              {registration ? 'Already have an account?' : 'New to Eventora?'}{' '}
              <Link
                className="rounded font-semibold text-brand underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand"
                to={registration ? '/login' : '/register'}
              >
                {registration ? 'Sign in' : 'Create an account'}
              </Link>
            </p>
          </div>
        </section>
      </div>
    </main>
  );
}
