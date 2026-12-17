import { Link, useSearchParams } from 'react-router';
import Notice from '../../components/Notice.jsx';
import Pagination from '../../components/Pagination.jsx';
import EventCard from './EventCard.jsx';
import EventFilters from './EventFilters.jsx';
import { useSearchEventsQuery } from './eventsApi.js';

const FILTERS = ['q', 'city', 'from', 'to'];

/** Builds "?q=..." without the empty values, and without page 1. */
function toSearch(filters, page = 1) {
  const params = new URLSearchParams(Object.entries(filters).filter(([, value]) => value));
  if (page > 1) params.set('page', page);
  return `?${params}`;
}

function Results({ filters, page }) {
  const { data, error, isLoading, isFetching, refetch } = useSearchEventsQuery({ ...filters, page });

  // While another page loads, `data` still holds the previous one.
  if (isLoading || (isFetching && !data)) return <Notice>Loading events…</Notice>;
  if (error) {
    return (
      <Notice tone="error" title="Could not load the events">
        <p>{error.message}</p>
        <button type="button" className="button" onClick={refetch} disabled={isFetching}>Try again</button>
      </Notice>
    );
  }
  if (data.items.length === 0) {
    const isPastLastPage = data.total > 0;
    return (
      <Notice tone="empty" title={isPastLastPage ? 'There are no events on this page' : 'No events found'}>
        {isPastLastPage && <Link to={toSearch(filters)}>Go to the first page</Link>}
        {!isPastLastPage && FILTERS.some((name) => filters[name]) && <p>Try different words, or clear the filters.</p>}
      </Notice>
    );
  }
  return (
    <div aria-busy={isFetching} className={isFetching ? 'is-refreshing' : undefined}>
      <p className="result-count">{data.total} {data.total === 1 ? 'event' : 'events'}</p>
      <ul className="event-grid">
        {data.items.map((event) => <EventCard key={event.id} event={event} />)}
      </ul>
      <Pagination {...data} hrefFor={(target) => toSearch(filters, target)} />
    </div>
  );
}

export default function EventListPage() {
  // The URL is the only place where filters and page are stored.
  const [searchParams, setSearchParams] = useSearchParams();
  const filters = Object.fromEntries(FILTERS.map((name) => [name, searchParams.get(name) ?? '']));
  const page = searchParams.get('page') ?? '1';

  return (
    <>
      <h1>Events</h1>
      {/* The key resets the inputs when the URL changes, for example on "back". */}
      <EventFilters
        key={toSearch(filters)}
        filters={filters}
        onApply={(values) => setSearchParams(toSearch(values))}
      />
      <Results filters={filters} page={page} />
    </>
  );
}
