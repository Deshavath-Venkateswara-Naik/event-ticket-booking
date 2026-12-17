import express, { Router } from 'express';
import { z } from 'zod';
import { HttpError } from '../errors.js';
import { validate } from '../middleware/validate.js';
import { applySuccessfulPayment } from './payments.js';
import { isValidSignature } from './signature.js';

const webhookSchema = z.object(
  {
    paymentId: z.guid({ error: 'paymentId must be a valid id' }).toLowerCase(),
    holdId: z.guid({ error: 'holdId must be a valid id' }).toLowerCase(),
    status: z.literal('succeeded', { error: 'status must be succeeded' }),
    amount: z.int({ error: 'amount must be a whole number' }),
  },
  { error: 'Request body must be a JSON object' },
);

function parseJson(rawBody) {
  try {
    return JSON.parse(rawBody);
  } catch {
    throw new HttpError(400, 'Request body is not valid JSON');
  }
}

export const webhookRouter = Router();

// express.raw keeps the exact bytes, whatever Content-Type the sender uses.
webhookRouter.post('/payment', express.raw({ type: () => true }), async (req, res) => {
  const rawBody = req.body ?? Buffer.alloc(0);
  if (!isValidSignature(rawBody, req.get('X-Signature'))) {
    throw new HttpError(400, 'Missing or invalid signature');
  }
  const status = await applySuccessfulPayment(validate(webhookSchema, parseJson(rawBody)));
  // Also 200 when a refund is due: the webhook was handled, so a retry is pointless.
  res.json({ received: true, paymentStatus: status });
});
