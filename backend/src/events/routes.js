import { Router } from 'express';
import { pool, withTransaction } from '../db.js';
import { HttpError } from '../errors.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { uuidParam } from '../middleware/uuidParam.js';
import { validate } from '../middleware/validate.js';
import { createEvent } from './createEvent.js';
import { createEventSchema, updateEventSchema } from './schemas.js';
import { searchEvents, searchSchema } from './search.js';

/** Returns the event with every seat, or throws a 404. */
async function getEventWithSeats(db, eventId) {
  const { rows: [event] } = await db.query(
    `SELECT id, organizer_id AS "organizerId", name, venue, city,
            starts_at AS "startsAt", description, status
     FROM events WHERE id = $1`,
    [eventId],
  );
  if (!event) throw new HttpError(404, 'Event not found');

  const { rows: seats } = await db.query(
    // By length first, so that row AA comes after row Z.
    `SELECT id, row, number, price, state FROM seats
     WHERE event_id = $1 ORDER BY length(row), row, number`,
    [eventId],
  );
  return { ...event, seats };
}

/**
 * Locks the event until the transaction ends and returns its status. Throws a
 * 404 if it does not exist, or a 403 if another organizer owns it.
 */
async function lockOwnEvent(client, eventId, organizerId) {
  const { rows: [event] } = await client.query(
    'SELECT organizer_id, status FROM events WHERE id = $1 FOR UPDATE',
    [eventId],
  );
  if (!event) throw new HttpError(404, 'Event not found');
  if (event.organizer_id !== organizerId) {
    throw new HttpError(403, 'You can only change your own events');
  }
  return event.status;
}

export const eventsRouter = Router();
const organizerOnly = [authenticate, requireRole('organizer')];

eventsRouter.param('id', uuidParam('Event'));

eventsRouter.post('/', organizerOnly, async (req, res) => {
  const input = validate(createEventSchema, req.body);
  const event = await withTransaction(async (client) => {
    const eventId = await createEvent(client, req.user.id, input);
    return getEventWithSeats(client, eventId);
  });
  res.status(201).json(event);
});

eventsRouter.get('/', async (req, res) => {
  res.json(await searchEvents(validate(searchSchema, req.query)));
});

eventsRouter.get('/:id', async (req, res) => {
  res.json(await getEventWithSeats(pool, req.params.id));
});

eventsRouter.put('/:id', organizerOnly, async (req, res) => {
  const event = await withTransaction(async (client) => {
    const status = await lockOwnEvent(client, req.params.id, req.user.id);
    const changes = validate(updateEventSchema, req.body);
    if (status === 'cancelled') {
      throw new HttpError(409, 'A cancelled event cannot be edited');
    }
    // Fields that were not sent arrive as NULL and keep their current value.
    await client.query(
      `UPDATE events SET
         name        = COALESCE($2, name),
         venue       = COALESCE($3, venue),
         city        = COALESCE($4, city),
         starts_at   = COALESCE($5, starts_at),
         description = COALESCE($6, description)
       WHERE id = $1`,
      [req.params.id, changes.name, changes.venue, changes.city, changes.startsAt, changes.description],
    );
    return getEventWithSeats(client, req.params.id);
  });
  res.json(event);
});

// Cancelling twice is harmless: the second call returns the same result.
eventsRouter.post('/:id/cancel', organizerOnly, async (req, res) => {
  const event = await withTransaction(async (client) => {
    await lockOwnEvent(client, req.params.id, req.user.id);
    await client.query(`UPDATE events SET status = 'cancelled' WHERE id = $1`, [req.params.id]);
    return getEventWithSeats(client, req.params.id);
  });
  res.json(event);
});
