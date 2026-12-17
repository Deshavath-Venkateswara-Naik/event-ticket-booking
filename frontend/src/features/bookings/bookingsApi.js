import { api } from '../../services/api.js';

const PAGE_SIZE = 10;

const bookingsApi = api.injectEndpoints({
  endpoints: (build) => ({
    myBookings: build.query({
      query: (page) => `/bookings/me?${new URLSearchParams({ page, limit: PAGE_SIZE })}`,
      // Always ask again on opening the page, so a new booking is never missing.
      keepUnusedDataFor: 0,
    }),
  }),
});

export const { useMyBookingsQuery } = bookingsApi;
