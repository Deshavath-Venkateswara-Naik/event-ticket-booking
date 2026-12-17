import { api } from '../../services/api.js';

const organizerApi = api.injectEndpoints({
  endpoints: (build) => ({
    createEvent: build.mutation({
      query: (body) => ({ path: '/events', method: 'POST', body }),
    }),
  }),
});

export const { useCreateEventMutation } = organizerApi;
