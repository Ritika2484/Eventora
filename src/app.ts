import express from 'express';
import { loginRouter } from './auth/login.js';
import { registrationRouter } from './auth/registration.js';
import { bookingsRouter } from './bookings/bookings.js';
import { eventsRouter } from './events/events.js';
import { handleError, notFound } from './http/errors.js';

const app = express();
app.disable('x-powered-by');
if (process.env.TRUSTED_PROXY_IPS) {
  app.set('trust proxy', process.env.TRUSTED_PROXY_IPS);
}

app.use((_request, response, next) => {
  response.set({
    'Cache-Control': 'no-store',
    'Content-Security-Policy':
      "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
  });
  if (process.env.NODE_ENV === 'production') {
    response.set('Strict-Transport-Security', 'max-age=31536000');
  }
  next();
});

app.get('/api/health', (_request, response) => {
  response.sendStatus(200);
});

app.use('/api/auth', registrationRouter, loginRouter);
app.use('/api/bookings', bookingsRouter);
app.use('/api/events', eventsRouter);
app.use(notFound);
app.use(handleError);

export default app;
