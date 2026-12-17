import { Link } from 'react-router';
import { formatDateTime, formatMoney } from '../../lib/format.js';

function availability({ status, seatsLeft }) {
  if (status === 'cancelled') return { text: 'Cancelled', tone: 'danger' };
  if (seatsLeft === 0) return { text: 'No seats left', tone: 'danger' };
  return { text: `${seatsLeft} ${seatsLeft === 1 ? 'seat' : 'seats'} left`, tone: 'ok' };
}

export default function EventCard({ event }) {
  const { text, tone } = availability(event);
  return (
    <li className="card event-card">
      <h2><Link to={`/events/${event.id}`}>{event.name}</Link></h2>
      <p>{event.venue}, {event.city}</p>
      <p><time dateTime={event.startsAt}>{formatDateTime(event.startsAt)}</time></p>
      <p className="event-card-footer">
        <span>From <strong>{formatMoney(event.startingPrice)}</strong></span>
        <span className={`badge badge-${tone}`}>{text}</span>
      </p>
    </li>
  );
}
