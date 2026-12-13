import { Navigate, Route, Routes } from 'react-router';
import { useAuthSession } from '../auth/AuthProvider';
import { AuthPage } from '../pages/AuthPage';

function EventsLanding() {
  const session = useAuthSession();
  if (!session) {
    return <Navigate to="/login" replace />;
  }

  return (
    <main className="mx-auto max-w-6xl px-6 py-12">
      <h1 className="text-3xl font-bold tracking-tight">Events</h1>
      <p role="status" className="mt-3 text-muted">
        Signed in as {session.user.email}.
      </p>
    </main>
  );
}

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<AuthPage key="login" mode="login" />} />
      <Route
        path="/register"
        element={<AuthPage key="register" mode="register" />}
      />
      <Route path="/events" element={<EventsLanding />} />
      <Route path="*" element={<Navigate to="/login" replace />} />
    </Routes>
  );
}
