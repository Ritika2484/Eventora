import { requestJson } from '../api/client';
import type { AuthSession } from './AuthProvider';
import type { Credentials } from './credentials';

export type AuthMode = 'login' | 'register';

export async function submitCredentials(
  mode: AuthMode,
  credentials: Credentials,
  signal: AbortSignal,
): Promise<AuthSession | null> {
  const options = { method: 'POST', body: credentials, signal };
  if (mode === 'login') {
    return requestJson<AuthSession>('/api/auth/login', options);
  }

  await requestJson<AuthSession['user']>('/api/auth/register', options);
  return null;
}
