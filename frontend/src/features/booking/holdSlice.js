import { createSlice, isAnyOf } from '@reduxjs/toolkit';
import { loggedOut, sessionExpired } from '../auth/authSlice.js';
import { confirmBooking, createHold, loadHold, payForHold, releaseHold } from './thunks.js';

const initialState = { current: null, creating: false, releasing: false, error: null };

/**
 * The customer's latest hold. Once its status is no longer 'active', nothing
 * treats it as a hold any more, and the checkout page returns to the seat map.
 */
const holdSlice = createSlice({
  name: 'hold',
  initialState,
  reducers: {
    /** The countdown reached zero. */
    holdExpired(state) {
      if (state.current) state.current.status = 'expired';
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(createHold.pending, (state) => { state.creating = true; })
      .addCase(createHold.fulfilled, (state, { payload }) => {
        Object.assign(state, initialState, { current: payload });
      })
      .addCase(createHold.rejected, (state) => { state.creating = false; })
      .addCase(loadHold.pending, (state, { meta }) => {
        state.error = null;
        if (state.current?.holdId !== meta.arg) state.current = null;
      })
      .addCase(loadHold.fulfilled, (state, { payload }) => { state.current = payload; })
      .addCase(loadHold.rejected, (state, { payload, error }) => {
        state.error = payload?.message ?? error.message;
      })
      .addCase(releaseHold.pending, (state) => {
        state.releasing = true;
        state.error = null;
      })
      .addCase(releaseHold.fulfilled, (state, { payload }) => {
        state.releasing = false;
        state.current = payload;
      })
      .addCase(releaseHold.rejected, (state, { payload, error }) => {
        state.releasing = false;
        state.error = payload?.message ?? error.message;
      })
      .addCase(payForHold.fulfilled, (state, { payload }) => {
        if (payload.status === 'refund_required' && state.current) state.current.status = 'refunded';
      })
      .addCase(confirmBooking.fulfilled, (state) => {
        if (state.current) state.current.status = 'consumed';
      })
      .addMatcher(isAnyOf(loggedOut, sessionExpired), () => initialState);
  },
});

export const { holdExpired } = holdSlice.actions;
export const holdReducer = holdSlice.reducer;
export const selectActiveHold = (state) =>
  (state.hold.current?.status === 'active' ? state.hold.current : null);
