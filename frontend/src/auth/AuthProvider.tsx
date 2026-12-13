import { createContext, useContext, useState } from 'react';
import type { PropsWithChildren } from 'react';

export type AuthSession = {
  token: string;
  user: { id: string; email: string; role: 'USER' | 'ADMIN' };
};

const SessionContext = createContext<AuthSession | null | undefined>(undefined);
const SessionWriterContext = createContext<
  ((session: AuthSession | null) => void) | undefined
>(undefined);

export function AuthProvider({ children }: PropsWithChildren) {
  const [session, setSession] = useState<AuthSession | null>(null);
  return (
    <SessionWriterContext.Provider value={setSession}>
      <SessionContext.Provider value={session}>
        {children}
      </SessionContext.Provider>
    </SessionWriterContext.Provider>
  );
}

export function useAuthSession() {
  const session = useContext(SessionContext);
  if (session === undefined) {
    throw new Error('Authentication requires the app provider.');
  }
  return session;
}

export function useSetAuthSession() {
  const setSession = useContext(SessionWriterContext);
  if (setSession === undefined) {
    throw new Error('Authentication requires the app provider.');
  }
  return setSession;
}
