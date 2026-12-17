import { createServer } from 'node:http';
import { app } from './app.js';
import { config } from './config.js';

// An explicit HTTP server, so Socket.IO can share it.
const server = createServer(app);

server.listen(config.port, () => {
  console.log(`API listening on http://localhost:${config.port}`);
});
