import { Router } from 'express';
import { z } from 'zod';
import { authenticate, requireRole } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { createPayment } from './payments.js';

const paymentSchema = z.object(
  { holdId: z.guid({ error: 'holdId is required and must be a valid id' }) },
  { error: 'Request body must be a JSON object' },
);

export const paymentsRouter = Router();

paymentsRouter.post('/', authenticate, requireRole('customer'), async (req, res) => {
  const { holdId } = validate(paymentSchema, req.body);
  const { payment, created } = await createPayment(req.user.id, holdId);
  res.status(created ? 201 : 200).json(payment);
});
