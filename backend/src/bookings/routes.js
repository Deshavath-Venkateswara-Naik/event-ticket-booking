import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../db.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { DEFAULT_LIMIT, paginationParams } from '../pagination.js';

const listSchema = z.object(paginationParams);

export const bookingsRouter = Router();

bookingsRouter.get('/me', authenticate, requireRole('customer'), async (req, res) => {
  const { page = 1, limit = DEFAULT_LIMIT } = validate(listSchema, req.query);
  const [items, count] = await Promise.all([
    pool.query(
      `SELECT bookings.id, bookings.hold_id AS "holdId", bookings.reference, bookings.total, bookings.created_at AS "createdAt",
              json_build_object('id', events.id, 'name', events.name, 'venue', events.venue,
                                'city', events.city, 'status', events.status) AS event,
              events.starts_at AS "startsAt",
              (SELECT json_agg(json_build_object('id', seats.id, 'row', seats.row,
                                                 'number', seats.number, 'price', seats.price)
                               ORDER BY length(seats.row), seats.row, seats.number)
               FROM seats WHERE seats.hold_id = bookings.hold_id) AS seats
       FROM bookings JOIN events ON events.id = bookings.event_id
       WHERE bookings.user_id = $1
       ORDER BY bookings.created_at DESC, bookings.id
       LIMIT $2 OFFSET $3`,
      [req.user.id, limit, (page - 1) * limit],
    ),
    pool.query('SELECT count(*)::int AS total FROM bookings WHERE user_id = $1', [req.user.id]),
  ]);
  res.json({
    // startsAt is added here because json_build_object would not format it in UTC.
    items: items.rows.map(({ startsAt, event, ...booking }) => ({
      ...booking,
      event: { ...event, startsAt },
    })),
    page,
    limit,
    total: count.rows[0].total,
  });
});
