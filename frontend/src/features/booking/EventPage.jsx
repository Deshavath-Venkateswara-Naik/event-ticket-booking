import { useCallback, useEffect } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import Notice from '../../components/Notice.jsx';
import { formatDateTime, formatMoney } from '../../lib/format.js';
import { selectUser } from '../auth/authSlice.js';
import Countdown from './Countdown.jsx';
import { holdExpired, selectActiveHold } from './holdSlice.js';
import SeatMap from './SeatMap.jsx';
import { MAX_SEATS, noticeDismissed, seatLabel, seatToggled, selectRows, selectSelectedSeats } from './seatsSlice.js';
import { createHold, loadEvent } from './thunks.js';
import { useEventRoom } from './useEventRoom.js';

function ActiveHoldBar({ hold }) {
  const dispatch = useDispatch();
  return (
    <div className="booking-bar">
      <p>
        You are holding {hold.seatIds.length} {hold.seatIds.length === 1 ? 'seat' : 'seats'} for{' '}
        <Countdown expiresAt={hold.expiresAt} onExpire={() => dispatch(holdExpired({ eventId: hold.eventId }))} />
      </p>
      <Link className="button" to={`/checkout/${hold.holdId}`}>Go to checkout</Link>
    </div>
  );
}

function SelectionBar({ event, seats, user }) {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const location = useLocation();
  const creating = useSelector((state) => state.hold.creating);
  const total = seats.reduce((sum, seat) => sum + seat.price, 0);

  async function handleHold() {
    const result = await dispatch(createHold({ eventId: event.id, seatIds: seats.map((seat) => seat.id) }));
    if (createHold.fulfilled.match(result)) navigate(`/checkout/${result.payload.holdId}`);
  }

  return (
    <div className="booking-bar">
      <p aria-live="polite">
        {seats.length === 0 ? `Choose up to ${MAX_SEATS} seats` : (
          <>
            <strong>{seats.map(seatLabel).join(', ')}</strong><br />
            Total: <strong>{formatMoney(total)}</strong>
            {seats.length === MAX_SEATS && ` (${MAX_SEATS} seats is the maximum)`}
          </>
        )}
      </p>
      {user ? (
        <button type="button" className="button" disabled={seats.length === 0 || creating} onClick={handleHold}>
          {creating ? 'Holding…' : 'Hold seats'}
        </button>
      ) : (
        <Link className="button" to="/login" state={{ from: location }}>Log in to book</Link>
      )}
    </div>
  );
}

export default function EventPage() {
  const { eventId } = useParams();
  const dispatch = useDispatch();
  const user = useSelector(selectUser);
  const { details: event, error } = useSelector((state) => state.event);
  const { selectedIds, notice, holding } = useSelector((state) => state.seats);
  const rows = useSelector(selectRows);
  const selectedSeats = useSelector(selectSelectedSeats);
  const activeHold = useSelector(selectActiveHold);
  const connection = useEventRoom(eventId);

  useEffect(() => {
    dispatch(loadEvent(eventId));
  }, [dispatch, eventId]);
  const toggleSeat = useCallback((seatId) => dispatch(seatToggled(seatId)), [dispatch]);

  if (event?.id !== eventId) {
    if (!error) return <Notice>Loading the event…</Notice>;
    return (
      <Notice tone="error" title="Could not load the event">
        <p>{error}</p>
        <button type="button" className="button" onClick={() => dispatch(loadEvent(eventId))}>Try again</button>
        <p><Link to="/">Back to events</Link></p>
      </Notice>
    );
  }

  const isCancelled = event.status === 'cancelled';
  const holdHere = activeHold?.eventId === eventId ? activeHold : null;
  const canBook = !isCancelled && user?.role !== 'organizer';

  return (
    <>
      <p className="back-link"><Link to="/">All events</Link></p>
      <h1>{event.name}</h1>
      <p>{event.venue}, {event.city}</p>
      <p><time dateTime={event.startsAt}>{formatDateTime(event.startsAt)}</time></p>
      {event.description && <p className="event-description">{event.description}</p>}

      <div className="page-notices">
        {isCancelled && <Notice tone="error" title="This event has been cancelled">Seats can no longer be booked.</Notice>}
        {user?.role === 'organizer' && !isCancelled && <Notice>Log in as a customer to book seats.</Notice>}
        {notice?.eventId === eventId && (
          <Notice tone={notice.tone} title={notice.title} onDismiss={() => dispatch(noticeDismissed())}>{notice.text}</Notice>
        )}
        {error && <Notice tone="error">The seats could not be refreshed. {error}</Notice>}
        {connection === 'connecting' && <p className="field-hint">Connecting to live seat updates…</p>}
        {connection === 'off' && <p className="field-hint">Log in to see seat changes as they happen.</p>}
      </div>

      {rows.length === 0
        ? <Notice tone="empty" title="This event has no seats" />
        : (
          <SeatMap
            rows={rows}
            selectedIds={selectedIds}
            isLocked={!canBook || holding || holdHere !== null}
            onToggle={toggleSeat}
          />
        )}
      {canBook && rows.length > 0 && (holdHere
        ? <ActiveHoldBar hold={holdHere} />
        : <SelectionBar event={event} seats={selectedSeats} user={user} />)}
    </>
  );
}
