import cors from 'cors';
import express from 'express';
import { authRouter } from './auth/routes.js';
import { bookingsRouter } from './bookings/routes.js';
import { config } from './config.js';
import { pool } from './db.js';
import { eventsRouter } from './events/routes.js';
import { holdsRouter } from './holds/routes.js';
import { errorHandler } from './middleware/errorHandler.js';
import { mockProviderRouter } from './payments/mockProvider.js';
import { paymentsRouter } from './payments/routes.js';
import { webhookRouter } from './payments/webhook.js';

export const app = express();

// The frontend reads Date to run its countdown on the server's clock.
app.use(cors({ origin: config.corsOrigin, exposedHeaders: ['Date'] }));
// Before express.json(): the signature covers the raw bytes of the body.
app.use('/webhooks', webhookRouter);
app.use(express.json());

app.get('/health', async (req, res) => {
  await pool.query('SELECT 1');
  res.json({ status: 'ok' });
});

app.use('/auth', authRouter);
app.use('/events', eventsRouter);
app.use(holdsRouter);
app.use('/payments', paymentsRouter);
app.use('/mock-provider', mockProviderRouter);
app.use('/bookings', bookingsRouter);

app.use((req, res) => {
  res.status(404).json({ error: 'Route not found' });
});
app.use(errorHandler);
