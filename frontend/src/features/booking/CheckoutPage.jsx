import { useEffect } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { Link, Navigate, useParams } from 'react-router';
import Notice from '../../components/Notice.jsx';
import { formatDateTime, formatMoney } from '../../lib/format.js';
import Countdown from './Countdown.jsx';
import { holdExpired } from './holdSlice.js';
import { confirmationRequested } from './paymentSlice.js';
import { seatLabel } from './seatsSlice.js';
import { confirmBooking, loadEvent, loadHold, payForHold, releaseHold } from './thunks.js';

function SeatList({ seats }) {
  return (
    <ul className="seat-list">
      {seats.map((seat) => (
        <li key={seat.id}><span>Seat {seatLabel(seat)}</span><span>{formatMoney(seat.price)}</span></li>
      ))}
    </ul>
  );
}

function Confirmation({ booking }) {
  return (
    <section className="card checkout">
      <h1>Booking confirmed</h1>
      <p>Your booking reference is</p>
      <p className="reference">{booking.reference}</p>
      <h2>{booking.event.name}</h2>
      <p>{booking.event.venue}, {booking.event.city}</p>
      <p>{formatDateTime(booking.event.startsAt)}</p>
      <SeatList seats={booking.seats} />
      <p className="total-row"><span>Total paid</span><strong>{formatMoney(booking.total)}</strong></p>
      <p>We are sending a confirmation to your email address.</p>
      <div className="checkout-actions">
        <Link className="button" to="/bookings">My bookings</Link>
        <Link className="button button-secondary" to="/">More events</Link>
      </div>
    </section>
  );
}

function HoldDetails({ hold, event, seats }) {
  const dispatch = useDispatch();
  const payment = useSelector((state) => state.payment);
  const { releasing, error: holdError } = useSelector((state) => state.hold);
  const isPaying = payment.status === 'submitting';
  const error = payment.error ?? holdError;

  return (
    <section className="card checkout">
      <h1>Checkout</h1>
      <h2>{event.name}</h2>
      <p>{event.venue}, {event.city}</p>
      <p>{formatDateTime(event.startsAt)}</p>
      <p className="time-left">
        <span>Your seats are held for</span>
        <Countdown
          expiresAt={hold.expiresAt}
          // A running payment decides for itself whether it was in time.
          isPaused={isPaying || releasing}
          onExpire={() => dispatch(holdExpired({ eventId: hold.eventId }))}
        />
      </p>
      <SeatList seats={seats} />
      <p className="total-row"><span>Total</span><strong>{formatMoney(hold.total)}</strong></p>
      {error && (
        <Notice tone="error" title={payment.error ? 'The payment did not go through' : undefined}>
          {error}{payment.error && ' You can try again while your seats are held.'}
        </Notice>
      )}
      <div className="checkout-actions">
        <button type="button" className="button" disabled={isPaying || releasing} onClick={() => dispatch(payForHold(hold.holdId))}>
          {isPaying ? 'Paying…' : `Pay ${formatMoney(hold.total)}`}
        </button>
        <button type="button" className="button button-secondary" disabled={isPaying || releasing} onClick={() => dispatch(releaseHold(hold.holdId))}>
          {releasing ? 'Releasing…' : 'Release seats'}
        </button>
      </div>
      <p className="field-hint">This is a demo. No real money is charged.</p>
    </section>
  );
}

export default function CheckoutPage() {
  const { holdId } = useParams();
  const dispatch = useDispatch();
  const { current, error: holdError } = useSelector((state) => state.hold);
  const { details: event, error: eventError } = useSelector((state) => state.event);
  const seatsById = useSelector((state) => state.seats.byId);
  const payment = useSelector((state) => state.payment);

  const hold = current?.holdId === holdId ? current : null;
  const isLoaded = hold !== null;
  const eventId = hold?.eventId;
  const hasEvent = event !== null && event.id === eventId;
  const isConfirming = isLoaded && payment.holdId === holdId && payment.status === 'confirming';

  // Coming from the seat map everything is here already. After a reload it is not.
  useEffect(() => {
    if (!isLoaded) dispatch(loadHold(holdId));
  }, [dispatch, holdId, isLoaded]);
  useEffect(() => {
    if (eventId && !hasEvent) dispatch(loadEvent(eventId));
  }, [dispatch, eventId, hasEvent]);
  useEffect(() => {
    if (!isConfirming) return undefined;
    const polling = dispatch(confirmBooking(holdId));
    return () => polling.abort();
  }, [dispatch, holdId, isConfirming]);

  if (hold && !['active', 'consumed'].includes(hold.status)) {
    // Expired, released or refunded. The seat map shows the reason.
    return <Navigate to={`/events/${hold.eventId}`} replace />;
  }
  if (hold && payment.status === 'confirmed') return <Confirmation booking={payment.booking} />;
  if (isConfirming) {
    return <Notice title="Payment received">Waiting for your booking to be confirmed…</Notice>;
  }
  if (hold && payment.status === 'unconfirmed') {
    return (
      <Notice tone="error" title="Not confirmed yet">
        <p>{payment.error} You do not need to pay again.</p>
        <button type="button" className="button" onClick={() => dispatch(confirmationRequested())}>Check again</button>
      </Notice>
    );
  }
  if (hold && hasEvent) {
    return <HoldDetails hold={hold} event={event} seats={hold.seatIds.map((id) => seatsById[id]).filter(Boolean)} />;
  }

  const error = hold ? eventError : holdError;
  if (error) {
    return (
      <Notice tone="error" title="Could not load the checkout">
        <p>{error}</p>
        <button type="button" className="button" onClick={() => dispatch(hold ? loadEvent(eventId) : loadHold(holdId))}>Try again</button>
        <p><Link to="/">Back to events</Link></p>
      </Notice>
    );
  }
  return <Notice>Loading your seats…</Notice>;
}
