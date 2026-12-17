import { createServer } from 'node:http';
import { app } from './app.js';
import { config } from './config.js';
import { startExpiryJob } from './holds/expiryJob.js';
import { attachSocketServer } from './realtime/socketServer.js';

// An explicit HTTP server, so Express and Socket.IO share one port.
const server = createServer(app);
attachSocketServer(server);

server.listen(config.port, () => {
  console.log(`API listening on http://localhost:${config.port}`);
});

startExpiryJob(config.expiryJobIntervalSeconds * 1000);
