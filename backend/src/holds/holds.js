import { config } from '../config.js';
import { withTransaction } from '../db.js';
import { HttpError } from '../errors.js';
import { seatUpdates } from '../events/seatUpdates.js';

export const MAX_SEATS_PER_EVENT = 6;

const HOLD_COLUMNS = `
  id AS "holdId", event_id AS "eventId", total, expires_at AS "expiresAt",
  -- A hold past its time is expired, even before the expiry job has marked it.
  CASE WHEN status = 'active' AND expires_at <= now() THEN 'expired' ELSE status::text END AS status`;

/**
 * Holds all the seats, or none of them.
 *
 * Every transaction that touches seats locks them in id order. Two requests for
 * overlapping seats therefore queue up instead of deadlocking, and the second
 * one sees the state that the first one left behind.
 */
export async function createHold(userId, eventId, seatIds) {
  const hold = await withTransaction(async (client) => {
    // A shared lock: holds do not block each other, but the event cannot be
    // cancelled until this transaction ends.
    const { rows: [event] } = await client.query(
      'SELECT status FROM events WHERE id = $1 FOR SHARE',
      [eventId],
    );
    if (!event) throw new HttpError(404, 'Event not found');
    if (event.status === 'cancelled') throw new HttpError(409, 'This event has been cancelled');

    // Requests from one customer for one event take turns. Otherwise two of them
    // could count the same existing seats and both pass the limit.
    await client.query(
      `SELECT pg_advisory_xact_lock(hashtextextended('hold:' || $1 || ':' || $2, 0))`,
      [userId, eventId],
    );

    const { rows: seats } = await client.query(
      `SELECT id, row, number, price, state FROM seats
       WHERE id = ANY($1::uuid[]) AND event_id = $2
       ORDER BY id FOR UPDATE`,
      [seatIds, eventId],
    );
    if (seats.length !== seatIds.length) {
      throw new HttpError(400, 'Some of these seats do not exist in this event');
    }

    const unavailable = seats.filter((seat) => seat.state !== 'available');
    if (unavailable.length > 0) {
      const labels = unavailable.map((seat) => `${seat.row}${seat.number}`).join(', ');
      throw new HttpError(409, `These seats are no longer available: ${labels}`, {
        unavailableSeatIds: unavailable.map((seat) => seat.id),
      });
    }

    const { rows: [{ held }] } = await client.query(
      `SELECT count(*)::int AS held
       FROM holds JOIN seats ON seats.hold_id = holds.id
       WHERE holds.user_id = $1 AND holds.event_id = $2
         AND holds.status = 'active' AND holds.expires_at > now()`,
      [userId, eventId],
    );
    if (held + seats.length > MAX_SEATS_PER_EVENT) {
      throw new HttpError(
        409,
        `You can hold at most ${MAX_SEATS_PER_EVENT} seats per event, and you already hold ${held}`,
      );
    }

    const total = seats.reduce((sum, seat) => sum + seat.price, 0);
    const { rows: [created] } = await client.query(
      `INSERT INTO holds (user_id, event_id, total, expires_at)
       VALUES ($1, $2, $3, now() + make_interval(secs => $4))
       RETURNING ${HOLD_COLUMNS}`,
      [userId, eventId, total, config.holdDurationSeconds],
    );
    await client.query(
      `UPDATE seats SET state = 'held', hold_id = $1 WHERE id = ANY($2::uuid[])`,
      [created.holdId, seatIds],
    );
    return { ...created, seatIds };
  });
  // After the commit: a rolled-back hold is never announced.
  seatUpdates.emit('changed', { eventId: hold.eventId, seatIds, state: 'held' });
  return hold;
}

/** Throws a 404 for an unknown hold and a 403 for someone else's. */
function assertOwnHold(hold, userId) {
  if (!hold) throw new HttpError(404, 'Hold not found');
  if (hold.userId !== userId) throw new HttpError(403, 'This hold belongs to another customer');
}

export async function getHold(db, userId, holdId) {
  const { rows: [hold] } = await db.query(
    `SELECT ${HOLD_COLUMNS}, user_id AS "userId",
            ARRAY(SELECT seats.id FROM seats WHERE seats.hold_id = holds.id
                  ORDER BY length(row), row, number) AS "seatIds"
     FROM holds WHERE id = $1`,
    [holdId],
  );
  assertOwnHold(hold, userId);
  const { userId: _, ...publicHold } = hold;
  return publicHold;
}

/**
 * Returns the held seats of these holds to available, and returns their ids.
 * The caller must have locked the holds and must set their new status in the
 * same transaction.
 */
export async function freeSeats(client, holdIds) {
  const { rows } = await client.query(
    `WITH locked AS (
       SELECT id FROM seats
       WHERE hold_id = ANY($1::uuid[]) AND state = 'held'
       ORDER BY id FOR UPDATE
     )
     UPDATE seats SET state = 'available', hold_id = NULL
     FROM locked WHERE seats.id = locked.id
     RETURNING seats.id`,
    [holdIds],
  );
  return rows.map((row) => row.id);
}

export async function releaseHold(userId, holdId) {
  const released = await withTransaction(async (client) => {
    const { rows: [hold] } = await client.query(
      'SELECT user_id AS "userId", status FROM holds WHERE id = $1 FOR UPDATE',
      [holdId],
    );
    assertOwnHold(hold, userId);
    if (hold.status !== 'active') {
      const reason = hold.status === 'consumed' ? 'has already been paid for' : `is already ${hold.status}`;
      throw new HttpError(409, `This hold ${reason}`);
    }

    const seatIds = await freeSeats(client, [holdId]);
    const { rows: [updated] } = await client.query(
      `UPDATE holds SET status = 'released' WHERE id = $1 RETURNING ${HOLD_COLUMNS}`,
      [holdId],
    );
    return { ...updated, seatIds };
  });
  const { eventId, seatIds } = released;
  seatUpdates.emit('changed', { eventId, seatIds, state: 'available' });
  return released;
}
