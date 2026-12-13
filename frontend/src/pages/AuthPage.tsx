import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { ApiError } from '../api/client';
import { submitCredentials } from '../auth/auth-api';
import type { AuthMode } from '../auth/auth-api';
import { useSetAuthSession } from '../auth/AuthProvider';
import { validateCredentials } from '../auth/credentials';
import type { Credentials } from '../auth/credentials';

type SubmissionState =
  | { status: 'idle' | 'pending' }
  | { status: 'error'; message: string; field?: keyof Credentials };

function CredentialField({
  name,
  label,
  autoComplete,
  invalid,
  hint,
}: {
  name: keyof Credentials;
  label: string;
  autoComplete: string;
  invalid: boolean;
  hint?: string;
}) {
  const id = `auth-${name}`;
  const hintId = hint ? `${name}-hint` : undefined;

  return (
    <div className="space-y-2">
      <label className="block text-sm font-semibold" htmlFor={id}>
        {label}
      </label>
      <input
        className="auth-input"
        id={id}
        name={name}
        type={name}
        autoComplete={autoComplete}
        aria-invalid={invalid}
        aria-describedby={invalid ? 'auth-error' : hintId}
        required
      />
      {hint && (
        <p id={hintId} className="text-sm text-muted">
          {hint}
        </p>
      )}
    </div>
  );
}

export function AuthPage({ mode }: { mode: AuthMode }) {
  const registration = mode === 'register';
  const setSession = useSetAuthSession();
  const navigate = useNavigate();
  const locationState: unknown = useLocation().state;
  const registrationComplete = !registration && locationState === 'registered';
  const pendingRequest = useRef<AbortController | null>(null);
  const [submission, setSubmission] = useState<SubmissionState>({
    status: 'idle',
  });

  useEffect(() => () => pendingRequest.current?.abort(), []);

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
    if (issue) {
      setSubmission({ status: 'error', ...issue });
      form.querySelector<HTMLInputElement>(`[name="${issue.field}"]`)?.focus();
      return;
    }

    const controller = new AbortController();
    pendingRequest.current = controller;
    setSubmission({ status: 'pending' });
    try {
      const session = await submitCredentials(
        mode,
        credentials,
        controller.signal,
      );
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
        setSubmission({
          status: 'error',
          message:
            error instanceof ApiError
              ? error.message
              : 'Unable to connect to Eventora. Please try again.',
        });
      }
    } finally {
      pendingRequest.current = null;
    }
  }

  const error = submission.status === 'error' ? submission : null;
  const pending = submission.status === 'pending';
  const submitLabel = registration ? 'Create account' : 'Sign in';
  const pendingLabel = registration ? 'Creating account…' : 'Signing in…';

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
              aria-busy={pending}
              onSubmit={(event) => void submit(event)}
            >
              <CredentialField
                name="email"
                label="Email address"
                autoComplete={registration ? 'email' : 'username'}
                invalid={error?.field === 'email'}
              />
              <CredentialField
                name="password"
                label="Password"
                autoComplete={
                  registration ? 'new-password' : 'current-password'
                }
                invalid={error?.field === 'password'}
                hint={registration ? 'Use at least 12 characters.' : undefined}
              />

              {error && (
                <p
                  id="auth-error"
                  role="alert"
                  className="rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-900"
                >
                  {error.message}
                </p>
              )}

              <button
                className="flex min-h-12 w-full items-center justify-center rounded-xl bg-brand px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-brand-hover focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand disabled:cursor-wait disabled:opacity-70"
                type="submit"
                disabled={pending}
              >
                {pending ? pendingLabel : submitLabel}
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
