import { createSlice } from '@reduxjs/toolkit';
import { loadEvent } from './thunks.js';

/** The event being viewed, without its seats. They live in seatsSlice. */
const eventSlice = createSlice({
  name: 'event',
  initialState: { details: null, requestId: null, error: null },
  reducers: {},
  extraReducers: (builder) => {
    builder
      .addCase(loadEvent.pending, (state, { meta }) => {
        state.requestId = meta.requestId;
        state.error = null;
        // A reload of the same event keeps the old details on screen.
        if (state.details?.id !== meta.arg) state.details = null;
      })
      .addCase(loadEvent.fulfilled, (state, { payload, meta }) => {
        if (state.requestId !== meta.requestId) return;
        const { seats, ...details } = payload;
        state.details = details;
      })
      .addCase(loadEvent.rejected, (state, { payload, error, meta }) => {
        if (state.requestId === meta.requestId) state.error = payload?.message ?? error.message;
      });
  },
});

export const eventReducer = eventSlice.reducer;
