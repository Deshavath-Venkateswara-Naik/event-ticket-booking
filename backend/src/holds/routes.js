import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../db.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { uuidParam } from '../middleware/uuidParam.js';
import { validate } from '../middleware/validate.js';
import { createHold, getHold, releaseHold } from './holds.js';

const holdSchema = z.object(
  {
    seatIds: z
      .array(
        z.guid({ error: 'Every seat id must be a valid id' }).toLowerCase(),
        { error: 'seatIds is required and must be a list of seat ids' },
      )
      .min(1, 'Choose at least one seat')
      .refine((ids) => new Set(ids).size === ids.length, 'seatIds must not contain duplicates'),
  },
  { error: 'Request body must be a JSON object' },
);

export const holdsRouter = Router();
const customerOnly = [authenticate, requireRole('customer')];

holdsRouter.param('eventId', uuidParam('Event'));
holdsRouter.param('holdId', uuidParam('Hold'));

holdsRouter.post('/events/:eventId/holds', customerOnly, async (req, res) => {
  const { seatIds } = validate(holdSchema, req.body);
  res.status(201).json(await createHold(req.user.id, req.params.eventId, seatIds));
});

holdsRouter.get('/holds/:holdId', customerOnly, async (req, res) => {
  res.json(await getHold(pool, req.user.id, req.params.holdId));
});

holdsRouter.delete('/holds/:holdId', customerOnly, async (req, res) => {
  res.json(await releaseHold(req.user.id, req.params.holdId));
});
