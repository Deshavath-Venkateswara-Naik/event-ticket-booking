import cors from 'cors';
import express from 'express';
import { authRouter } from './auth/routes.js';
import { config } from './config.js';
import { pool } from './db.js';
import { eventsRouter } from './events/routes.js';
import { holdsRouter } from './holds/routes.js';
import { errorHandler } from './middleware/errorHandler.js';

export const app = express();

app.use(cors({ origin: config.corsOrigin }));
app.use(express.json());

app.get('/health', async (req, res) => {
  await pool.query('SELECT 1');
  res.json({ status: 'ok' });
});

app.use('/auth', authRouter);
app.use('/events', eventsRouter);
app.use(holdsRouter);

app.use((req, res) => {
  res.status(404).json({ error: 'Route not found' });
});
app.use(errorHandler);
