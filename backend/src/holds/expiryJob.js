import { pool, withTransaction } from '../db.js';
import { seatUpdates } from '../events/seatUpdates.js';
import { freeSeats } from './holds.js';

/**
 * Expires one hold and frees its seats in one transaction. Returns the freed
 * seat ids, or null if there is nothing to do: another instance is handling the
 * hold, or it was released or paid for in the meantime.
 */
async function expireHold(holdId) {
  return withTransaction(async (client) => {
    const { rowCount } = await client.query(
      `SELECT 1 FROM holds
       WHERE id = $1 AND status = 'active' AND expires_at <= now()
       FOR UPDATE SKIP LOCKED`,
      [holdId],
    );
    if (rowCount === 0) return null;

    const seatIds = await freeSeats(client, [holdId]);
    await client.query(`UPDATE holds SET status = 'expired' WHERE id = $1`, [holdId]);
    return seatIds;
  });
}

/** Expires every hold that is past its time, and returns how many it expired. */
export async function expireHolds() {
  const { rows: dueHolds } = await pool.query(
    `SELECT id, event_id AS "eventId" FROM holds
     WHERE status = 'active' AND expires_at <= now()
     ORDER BY expires_at`,
  );

  let expired = 0;
  const freedByEvent = new Map();
  for (const { id, eventId } of dueHolds) {
    try {
      const seatIds = await expireHold(id);
      if (seatIds) {
        expired += 1;
        freedByEvent.set(eventId, [...(freedByEvent.get(eventId) ?? []), ...seatIds]);
      }
    } catch (err) {
      // One bad hold must not keep the others locked. The next run retries it.
      console.error(`Could not expire hold ${id}`, err);
    }
  }

  for (const [eventId, seatIds] of freedByEvent) {
    if (seatIds.length > 0) seatUpdates.emit('changed', { eventId, seatIds, state: 'available' });
  }
  return expired;
}

/** Runs expireHolds now and then on every interval. Returns a function that stops it. */
export function startExpiryJob(intervalMs) {
  let running = false;

  async function run() {
    // A slow run must not overlap with the next one.
    if (running) return;
    running = true;
    try {
      console.log(`Expiry job: expired ${await expireHolds()} hold(s)`);
    } catch (err) {
      console.error('Expiry job failed, it will run again', err);
    } finally {
      running = false;
    }
  }

  run();
  const timer = setInterval(run, intervalMs);
  return () => clearInterval(timer);
}
