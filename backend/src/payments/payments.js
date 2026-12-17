import { randomInt } from 'node:crypto';
import { withTransaction } from '../db.js';
import { startConfirmationEmail } from '../email/sendConfirmation.js';
import { HttpError } from '../errors.js';
import { seatUpdates } from '../events/seatUpdates.js';

// Transactions lock rows in the order payment, hold, event, seats, so that they
// cannot deadlock with each other or with the hold code.

const PAYMENT_COLUMNS = `
  id AS "paymentId", hold_id AS "holdId", amount, status, refund_reason AS "refundReason"`;

/**
 * Locks the hold and returns it with `problem`: why it cannot be paid for, or
 * null. It checks the clock itself, so an expired hold is refused even if the
 * expiry job has not run yet.
 */
async function lockHoldForPayment(client, holdId) {
  const { rows: [hold] } = await client.query(
    `SELECT id, user_id AS "userId", event_id AS "eventId", total, status,
            expires_at <= clock_timestamp() AS "isOverdue"
     FROM holds WHERE id = $1 FOR UPDATE`,
    [holdId],
  );
  if (!hold) return null;

  // Locked so that the event cannot be cancelled while a payment goes through.
  const { rows: [event] } = await client.query(
    'SELECT status FROM events WHERE id = $1 FOR SHARE',
    [hold.eventId],
  );

  let problem = null;
  if (hold.status === 'consumed') problem = 'This hold has already been paid for';
  else if (hold.status === 'released') problem = 'This hold was released';
  else if (hold.status === 'expired' || hold.isOverdue) problem = 'This hold has expired';
  else if (event.status === 'cancelled') problem = 'This event has been cancelled';
  return { ...hold, problem };
}

/**
 * Creates a pending payment. A repeated request, such as a double click, gets
 * the pending payment that already exists, so nobody pays twice for one hold.
 */
export async function createPayment(userId, holdId) {
  return withTransaction(async (client) => {
    const hold = await lockHoldForPayment(client, holdId);
    if (!hold) throw new HttpError(404, 'Hold not found');
    if (hold.userId !== userId) throw new HttpError(403, 'This hold belongs to another customer');
    if (hold.problem) throw new HttpError(409, hold.problem);

    const { rows: [existing] } = await client.query(
      `SELECT ${PAYMENT_COLUMNS} FROM payments WHERE hold_id = $1 AND status = 'pending'`,
      [holdId],
    );
    if (existing) return { payment: existing, created: false };

    const { rows: [payment] } = await client.query(
      `INSERT INTO payments (hold_id, user_id, amount) VALUES ($1, $2, $3)
       RETURNING ${PAYMENT_COLUMNS}`,
      [holdId, userId, hold.total],
    );
    return { payment, created: true };
  });
}

export async function getOwnPayment(db, userId, paymentId) {
  const { rows: [row] } = await db.query(
    `SELECT ${PAYMENT_COLUMNS}, user_id AS "userId" FROM payments WHERE id = $1`,
    [paymentId],
  );
  if (!row) throw new HttpError(404, 'Payment not found');
  const { userId: ownerId, ...payment } = row;
  if (ownerId !== userId) throw new HttpError(403, 'This payment belongs to another customer');
  return payment;
}

/** A short code that is easy to read out: no 0, O, 1, I or L. */
function bookingReference() {
  const alphabet = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
  return `BK-${Array.from({ length: 10 }, () => alphabet[randomInt(alphabet.length)]).join('')}`;
}

/**
 * Applies a "succeeded" webhook whose signature has been verified, and returns
 * the resulting payment status. The booking exists only if this returns
 * 'succeeded'. If the seats cannot be sold, the money has still been taken, so
 * the payment is marked for refund with the reason. A wrong amount does the same
 * and then throws a 400.
 */
export async function applySuccessfulPayment({ paymentId, holdId, amount }) {
  const { status, sale, wrongAmount } = await withTransaction(async (client) => {
    // Deliveries of the same webhook take turns here.
    const { rows: [payment] } = await client.query(
      'SELECT hold_id AS "holdId", user_id AS "userId", status FROM payments WHERE id = $1 FOR UPDATE',
      [paymentId],
    );
    if (!payment) throw new HttpError(404, 'Payment not found');
    if (payment.holdId !== holdId) throw new HttpError(400, 'holdId does not match this payment');

    const markForRefund = async (reason) => {
      await client.query(
        `UPDATE payments SET status = 'refund_required', refund_reason = $2 WHERE id = $1`,
        [paymentId, reason],
      );
      return { status: 'refund_required' };
    };

    const hold = await lockHoldForPayment(client, holdId);
    if (amount !== hold.total) {
      const reason = `Paid amount ${amount} does not match the hold total ${hold.total}`;
      // A payment that is already settled keeps its outcome.
      if (payment.status === 'pending') await markForRefund(reason);
      return { wrongAmount: reason };
    }
    // A repeated delivery: the first one has already decided the outcome.
    if (payment.status !== 'pending') return { status: payment.status };
    if (hold.problem) return markForRefund(hold.problem);

    const { rows: seats } = await client.query(
      `SELECT id, price FROM seats WHERE hold_id = $1 AND state = 'held' ORDER BY id FOR UPDATE`,
      [holdId],
    );
    const seatTotal = seats.reduce((sum, seat) => sum + seat.price, 0);
    if (seats.length === 0 || seatTotal !== hold.total) {
      return markForRefund('The seats are no longer held by this customer');
    }

    const seatIds = seats.map((seat) => seat.id);
    await client.query(`UPDATE seats SET state = 'sold' WHERE id = ANY($1::uuid[])`, [seatIds]);
    await client.query(`UPDATE holds SET status = 'consumed' WHERE id = $1`, [holdId]);
    await client.query(`UPDATE payments SET status = 'succeeded' WHERE id = $1`, [paymentId]);
    const { rows: [booking] } = await client.query(
      `INSERT INTO bookings (user_id, event_id, hold_id, payment_id, reference, total)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [payment.userId, hold.eventId, holdId, paymentId, bookingReference(), hold.total],
    );
    return { status: 'succeeded', sale: { eventId: hold.eventId, seatIds, bookingId: booking.id } };
  });

  // Thrown after the commit, because throwing inside would undo the saved reason.
  if (wrongAmount) throw new HttpError(400, wrongAmount);
  // Only after the commit, and only for the delivery that made the sale.
  if (sale) {
    const { eventId, seatIds, bookingId } = sale;
    seatUpdates.emit('changed', { eventId, seatIds, state: 'sold' });
    // Not awaited: the webhook response does not depend on the mail server.
    startConfirmationEmail(bookingId);
  }
  return status;
}
