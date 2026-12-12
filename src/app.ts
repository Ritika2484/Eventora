import express from 'express';
import { registrationRouter } from './auth/registration.js';

const app = express();

app.get('/api/health', (_request, response) => {
  response.sendStatus(200);
});

app.use('/api/auth', registrationRouter);

export default app;
