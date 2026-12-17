import { createSlice, isAnyOf } from '@reduxjs/toolkit';
import { loggedOut, sessionExpired } from '../auth/authSlice.js';
import { confirmBooking, createHold, loadHold, payForHold } from './thunks.js';

/**
 * status: idle         nothing has been paid yet
 *         submitting   the payment requests are running
 *         confirming   paid, waiting for the server to report the booking
 *         confirmed    the server has reported the booking
 *         unconfirmed  gave up waiting, the customer can check again
 */
const initialState = { holdId: null, status: 'idle', error: null, booking: null };

const paymentSlice = createSlice({
  name: 'payment',
  initialState,
  reducers: {
    confirmationRequested(state) {
      state.status = 'confirming';
      state.error = null;
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(createHold.fulfilled, (state, { payload }) => ({ ...initialState, holdId: payload.holdId }))
      .addCase(loadHold.fulfilled, (state, { payload }) => {
        if (state.holdId !== payload.holdId) Object.assign(state, initialState, { holdId: payload.holdId });
        // Paid already, for example before a page reload. Find the booking.
        if (payload.status === 'consumed' && state.status !== 'confirmed') {
          state.status = 'confirming';
          state.error = null;
        }
      })
      .addCase(payForHold.pending, (state) => {
        state.status = 'submitting';
        state.error = null;
      })
      .addCase(payForHold.fulfilled, (state, { payload }) => {
        state.status = payload.status === 'succeeded' ? 'confirming' : 'idle';
      })
      .addCase(payForHold.rejected, (state, { payload, error }) => {
        // loadHold may have found out that the payment did go through.
        if (state.status !== 'submitting') return;
        state.status = 'idle';
        state.error = payload?.message ?? error.message;
      })
      .addCase(confirmBooking.fulfilled, (state, { payload }) => {
        state.status = 'confirmed';
        state.booking = payload;
      })
      .addCase(confirmBooking.rejected, (state, { payload, error, meta }) => {
        if (meta.aborted) return;
        state.status = 'unconfirmed';
        state.error = payload?.message ?? error.message;
      })
      .addMatcher(isAnyOf(loggedOut, sessionExpired), () => initialState);
  },
});

export const { confirmationRequested } = paymentSlice.actions;
export const paymentReducer = paymentSlice.reducer;
