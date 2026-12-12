import express from 'express';
import { loginRouter } from './auth/login.js';
import { registrationRouter } from './auth/registration.js';

const app = express();

app.get('/api/health', (_request, response) => {
  response.sendStatus(200);
});

app.use('/api/auth', registrationRouter, loginRouter);

export default app;
