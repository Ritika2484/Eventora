import app from './app.js';

const port = Number(process.env.PORT || 3000);
const server = app.listen({ port, host: process.env.EVENTORA_HOST });

server.once('listening', () => {
  const address = server.address();
  if (address && typeof address === 'object') {
    console.log(`Eventora listening on port ${address.port}`);
  }
});
