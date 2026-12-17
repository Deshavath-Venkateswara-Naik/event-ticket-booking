import { pool } from '../db.js';
import { confirmationMessage } from './confirmationMessage.js';
import { sendMail } from './transport.js';

// Far longer than the SMTP timeouts, so a send this old belongs to a process
// that stopped halfway.
const STALE_SENDING_MINUTES = 10;

/**
 * Takes the right to send this email, in one atomic update. Of any number of
 * simultaneous callers, only one gets true.
 */
async function claim(bookingId, condition) {
  const { rowCount } = await pool.query(
    `UPDATE bookings
     SET email_status = 'sending', email_attempts = email_attempts + 1, email_last_attempt_at = now()
     WHERE id = $1 AND (${condition})`,
    [bookingId],
  );
  return rowCount === 1;
}

async function loadBooking(bookingId) {
  const { rows: [booking] } = await pool.query(
    `SELECT users.email, bookings.reference, bookings.total, bookings.hold_id AS "holdId",
            events.name, events.venue, events.city, events.starts_at AS "startsAt"
     FROM bookings
     JOIN users ON users.id = bookings.user_id
     JOIN events ON events.id = bookings.event_id
     WHERE bookings.id = $1`,
    [bookingId],
  );
  const { rows: seats } = await pool.query(
    'SELECT row, number, price FROM seats WHERE hold_id = $1 ORDER BY length(row), row, number',
    [booking.holdId],
  );
  const { email, reference, total, ...event } = booking;
  return { email, reference, total, event, seats };
}

/** Sends a claimed email and records the outcome. Returns true if it was sent. */
async function deliver(bookingId) {
  let failure = null;
  try {
    await sendMail(confirmationMessage(await loadBooking(bookingId)));
  } catch (err) {
    failure = String(err?.message ?? err).slice(0, 500);
    // Only the message: the full error object can contain the SMTP conversation.
    console.error(`Confirmation email for booking ${bookingId} failed: ${failure}`);
  }
  await pool.query(
    'UPDATE bookings SET email_status = $2, email_error = $3 WHERE id = $1',
    [bookingId, failure === null ? 'sent' : 'failed', failure],
  );
  return failure === null;
}

const inProgress = new Set();

/**
 * Starts sending the email for a new booking and returns at once. It never
 * throws, because an email problem must not affect the paid booking.
 */
export function startConfirmationEmail(bookingId) {
  const task = claim(bookingId, `email_status = 'pending'`)
    .then((claimed) => claimed && deliver(bookingId))
    .catch((err) => console.error(`Could not process the email for booking ${bookingId}: ${err.message}`))
    .finally(() => inProgress.delete(task));
  inProgress.add(task);
}

/** Resolves when every email started so far has been sent or has failed. */
export async function emailsSettled() {
  await Promise.all(inProgress);
}

/**
 * Sends again every email that failed, never started, or was cut off halfway.
 * Returns { sent, failed }.
 */
export async function retryUnsentEmails() {
  const unsent = `email_status IN ('pending', 'failed') OR
    (email_status = 'sending' AND email_last_attempt_at < now() - interval '${STALE_SENDING_MINUTES} minutes')`;
  const { rows } = await pool.query(`SELECT id FROM bookings WHERE ${unsent} ORDER BY created_at`);

  const result = { sent: 0, failed: 0 };
  for (const { id } of rows) {
    // Claimed under the same condition, in case another process got here first.
    if (await claim(id, unsent)) result[(await deliver(id)) ? 'sent' : 'failed'] += 1;
  }
  return result;
}
