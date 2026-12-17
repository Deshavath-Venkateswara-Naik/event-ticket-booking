import { apiThunk } from '../../services/apiThunk.js';
import { ApiError } from '../../services/request.js';

const CONFIRM_ATTEMPTS = 20;
const CONFIRM_INTERVAL_MS = 1000;

/** Loads the event with all its seats. */
export const loadEvent = apiThunk('event/load', (eventId, call) =>
  call(`/events/${encodeURIComponent(eventId)}`));

export const createHold = apiThunk(
  'hold/create',
  async ({ eventId, seatIds }, call, { dispatch }) => {
    try {
      return await call(`/events/${eventId}/holds`, { method: 'POST', body: { seatIds } });
    } catch (err) {
      // Seats taken, event cancelled or limit reached: our picture is out of date.
      if (err.status === 409) await dispatch(loadEvent(eventId));
      throw err;
    }
  },
  { condition: (_, { getState }) => !getState().hold.creating },
);

export const loadHold = apiThunk('hold/load', (holdId, call) =>
  call(`/holds/${encodeURIComponent(holdId)}`));

export const releaseHold = apiThunk('hold/release', async (holdId, call, { dispatch }) => {
  try {
    return await call(`/holds/${holdId}`, { method: 'DELETE' });
  } catch (err) {
    // It may have expired in the meantime. Ask the server.
    if (err.status === 409) await dispatch(loadHold(holdId));
    throw err;
  }
});

/**
 * Pays for a hold. Success only means that the server has handled the payment:
 * confirmBooking then waits for the booking itself.
 */
export const payForHold = apiThunk(
  'payment/pay',
  async (holdId, call, { dispatch }) => {
    try {
      const { paymentId } = await call('/payments', { method: 'POST', body: { holdId } });
      return await call(`/mock-provider/payments/${paymentId}/complete`, { method: 'POST' });
    } catch (err) {
      // The hold may have expired, or the payment may have gone through although
      // its response was lost. The state of the hold tells which.
      if (err.status !== 401) await dispatch(loadHold(holdId));
      throw err;
    }
  },
  { condition: (_, { getState }) => !['submitting', 'confirming'].includes(getState().payment.status) },
);

/** Polls the customer's bookings until the one for this hold is there. */
export const confirmBooking = apiThunk('payment/confirm', async (holdId, call, { signal }) => {
  for (let attempt = 1; attempt <= CONFIRM_ATTEMPTS && !signal.aborted; attempt += 1) {
    try {
      // Newest first, so the new booking is on the first page.
      const { items } = await call('/bookings/me');
      const booking = items.find((item) => item.holdId === holdId);
      if (booking) return booking;
    } catch (err) {
      // A dropped connection is worth another try, a lost session is not.
      if (err.status === 401 || signal.aborted) throw err;
    }
    await new Promise((resolve) => { setTimeout(resolve, CONFIRM_INTERVAL_MS); });
  }
  throw new ApiError(0, 'Your booking is taking longer than usual to confirm.');
});
