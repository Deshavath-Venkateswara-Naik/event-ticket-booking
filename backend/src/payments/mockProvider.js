import { Router } from 'express';
import { pool } from '../db.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { uuidParam } from '../middleware/uuidParam.js';
import { getOwnPayment } from './payments.js';
import { sign } from './signature.js';

/**
 * Stands in for a real payment company. It only reports that the money was paid,
 * through a signed HTTP request like a real provider would. It never changes a
 * payment or booking itself: that is the webhook's job.
 */
export const mockProviderRouter = Router();

mockProviderRouter.param('paymentId', uuidParam('Payment'));

mockProviderRouter.post(
  '/payments/:paymentId/complete',
  authenticate,
  requireRole('customer'),
  async (req, res) => {
    const { paymentId, holdId, amount } = await getOwnPayment(pool, req.user.id, req.params.paymentId);
    const body = JSON.stringify({ paymentId, holdId, status: 'succeeded', amount });

    // The port this request came in on. Not the Host header, which the client
    // controls and could point at another server.
    const response = await fetch(`http://127.0.0.1:${req.socket.localPort}/webhooks/payment`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Signature': sign(body) },
      body,
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      throw new Error(`Webhook delivery failed with ${response.status}: ${await response.text()}`);
    }

    // Read again: this is the outcome the webhook decided.
    res.json(await getOwnPayment(pool, req.user.id, paymentId));
  },
);
