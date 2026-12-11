import express from 'express';

const app = express();

app.get('/api/health', (_request, response) => {
  response.sendStatus(200);
});

export default app;
