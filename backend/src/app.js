import cors from 'cors';
import express from 'express';
import { config } from './config.js';
import { pool } from './db.js';

export const app = express();

app.use(cors({ origin: config.corsOrigin }));
app.use(express.json());

app.get('/health', async (req, res) => {
  await pool.query('SELECT 1');
  res.json({ status: 'ok' });
});

app.use((req, res) => {
  res.status(404).json({ error: 'Route not found' });
});

// Every error leaves the API as { "error": "message" }.
// Express recognises an error handler by its four parameters.
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Request body is not valid JSON' });
  }
  const status = err.status ?? 500;
  if (status >= 500) {
    console.error(err);
    return res.status(status).json({ error: 'Something went wrong. Please try again.' });
  }
  res.status(status).json({ error: err.message });
});
