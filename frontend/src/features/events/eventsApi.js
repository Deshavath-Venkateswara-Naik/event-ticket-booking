import { api } from '../../services/api.js';

const PAGE_SIZE = 9;

/**
 * Turns a date such as 2030-01-31 into the timestamp of that moment in the
 * visitor's time zone, because the page shows dates in that zone too. Anything
 * that is not a date goes to the API unchanged, which then explains the problem.
 */
function localTimestamp(date, time) {
  if (!date) return '';
  const parsed = new Date(`${date}T${time}`);
  return Number.isNaN(parsed.getTime()) ? date : parsed.toISOString();
}

const eventsApi = api.injectEndpoints({
  endpoints: (build) => ({
    searchEvents: build.query({
      query: ({ q, city, from, to, page }) => {
        const params = new URLSearchParams({
          q,
          city,
          from: localTimestamp(from, '00:00:00.000'),
          to: localTimestamp(to, '23:59:59.999'),
          page,
          limit: PAGE_SIZE,
        });
        return `/events?${params}`;
      },
      // Seats left changes all the time, so old results are only shown while loading.
      keepUnusedDataFor: 0,
    }),
  }),
});

export const { useSearchEventsQuery } = eventsApi;
