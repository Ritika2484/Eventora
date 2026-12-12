import express from 'express';
import { loginRouter } from './auth/login.js';
import { registrationRouter } from './auth/registration.js';
import { bookingsRouter } from './bookings/bookings.js';
import { eventsRouter } from './events/events.js';
import { handleError, notFound } from './http/errors.js';

const app = express();

app.get('/api/health', (_request, response) => {
  response.sendStatus(200);
});

app.use('/api/auth', registrationRouter, loginRouter);
app.use('/api/bookings', bookingsRouter);
app.use('/api/events', eventsRouter);
app.use(notFound);
app.use(handleError);

export default app;
