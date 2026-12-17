import { Link, useSearchParams } from 'react-router';
import Notice from '../../components/Notice.jsx';
import Pagination from '../../components/Pagination.jsx';
import { formatDateTime, formatMoney } from '../../lib/format.js';
import { seatLabel } from '../booking/seatsSlice.js';
import { useMyBookingsQuery } from './bookingsApi.js';

function BookingCard({ booking }) {
  const { event, seats } = booking;
  return (
    <li className="card booking-card">
      <div>
        <h2><Link to={`/events/${event.id}`}>{event.name}</Link></h2>
        <p>{event.venue}, {event.city}</p>
        <p><time dateTime={event.startsAt}>{formatDateTime(event.startsAt)}</time></p>
        {event.status === 'cancelled' && <p><span className="badge badge-danger">Event cancelled</span></p>}
      </div>
      <dl>
        <div><dt>Reference</dt><dd>{booking.reference}</dd></div>
        <div><dt>Seats</dt><dd>{seats.map(seatLabel).join(', ')}</dd></div>
        <div><dt>Total</dt><dd>{formatMoney(booking.total)}</dd></div>
        <div><dt>Booked on</dt><dd>{formatDateTime(booking.createdAt)}</dd></div>
      </dl>
    </li>
  );
}

function Bookings({ page }) {
  const { data, error, isFetching, refetch } = useMyBookingsQuery(page);

  if (error) {
    return (
      <Notice tone="error" title="Could not load your bookings">
        <p>{error.message}</p>
        <button type="button" className="button" onClick={refetch} disabled={isFetching}>Try again</button>
      </Notice>
    );
  }
  if (!data) return <Notice>Loading your bookings…</Notice>;
  if (data.items.length === 0) {
    return data.total > 0 ? (
      <Notice tone="empty" title="There are no bookings on this page">
        <Link to="/bookings">Go to the first page</Link>
      </Notice>
    ) : (
      <Notice tone="empty" title="You have no bookings yet">
        <Link to="/">Find an event</Link>
      </Notice>
    );
  }
  return (
    <div aria-busy={isFetching} className={isFetching ? 'is-refreshing' : undefined}>
      <ul className="booking-list">
        {data.items.map((booking) => <BookingCard key={booking.id} booking={booking} />)}
      </ul>
      <Pagination {...data} hrefFor={(target) => (target > 1 ? `?page=${target}` : '/bookings')} />
    </div>
  );
}

export default function MyBookingsPage() {
  const [searchParams] = useSearchParams();
  return (
    <>
      <h1>My bookings</h1>
      <Bookings page={searchParams.get('page') ?? '1'} />
    </>
  );
}
