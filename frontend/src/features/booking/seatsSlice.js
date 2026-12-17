import { createSelector, createSlice } from '@reduxjs/toolkit';
import { loggedOut } from '../auth/authSlice.js';
import { holdExpired } from './holdSlice.js';
import { createHold, loadEvent, loadHold, payForHold, releaseHold } from './thunks.js';

export const MAX_SEATS = 6;
export const seatLabel = (seat) => `${seat.row}${seat.number}`;

const initialState = {
  eventId: null,
  byId: {},
  ids: [],
  selectedIds: [],
  requestId: null,
  // Live changes that arrive while a reload is running. The reload may return an
  // older picture, so they are applied again on top of it.
  changesWhileLoading: [],
  holding: false,
  // A message above the seat map: { eventId, tone, title, text }.
  notice: null,
};

function applyChange(state, { seatIds, state: seatState }) {
  for (const id of seatIds) {
    if (state.byId[id]) state.byId[id].state = seatState;
  }
}

/** Unselects seats that are no longer available, and returns their labels. */
function dropUnavailable(state) {
  const isAvailable = (id) => state.byId[id]?.state === 'available';
  const dropped = state.selectedIds.filter((id) => !isAvailable(id));
  state.selectedIds = state.selectedIds.filter(isAvailable);
  return dropped.map((id) => seatLabel(state.byId[id])).join(', ');
}

function noticeTaken(state, labels) {
  if (!labels) return;
  state.notice = {
    eventId: state.eventId,
    tone: 'error',
    title: 'Someone else got there first',
    text: `No longer available: ${labels}. ${state.selectedIds.length > 0
      ? 'Your other seats are still selected.'
      : 'Please choose other seats.'}`,
  };
}

const EXPIRED = {
  tone: 'error',
  title: 'Your hold has expired',
  text: 'The seats are being made available again. Choose your seats to start over.',
};

const seatsSlice = createSlice({
  name: 'seats',
  initialState,
  reducers: {
    seatToggled(state, { payload: id }) {
      state.notice = null;
      if (state.selectedIds.includes(id)) {
        state.selectedIds = state.selectedIds.filter((selected) => selected !== id);
      } else if (state.byId[id]?.state === 'available' && state.selectedIds.length < MAX_SEATS) {
        state.selectedIds.push(id);
      }
    },
    /** A live message. payload: { eventId, seatIds, state } */
    seatsChanged(state, { payload }) {
      if (payload.eventId !== state.eventId) return;
      if (state.requestId) state.changesWhileLoading.push(payload);
      applyChange(state, payload);
      // While our own hold request runs, "held" may well be about our own seats.
      if (!state.holding) noticeTaken(state, dropUnavailable(state));
    },
    noticeDismissed(state) {
      state.notice = null;
    },
  },
  extraReducers: (builder) => {
    const setNotice = (state, eventId, notice) => { state.notice = { eventId, ...notice }; };
    builder
      .addCase(loadEvent.pending, (state, { meta }) => {
        if (state.eventId !== meta.arg) {
          const notice = state.notice?.eventId === meta.arg ? state.notice : null;
          Object.assign(state, initialState, { eventId: meta.arg, notice });
        }
        state.requestId = meta.requestId;
        state.changesWhileLoading = [];
      })
      .addCase(loadEvent.fulfilled, (state, { payload, meta }) => {
        if (state.requestId !== meta.requestId) return;
        state.ids = payload.seats.map((seat) => seat.id);
        state.byId = Object.fromEntries(payload.seats.map((seat) => [seat.id, seat]));
        state.changesWhileLoading.forEach((change) => applyChange(state, change));
        state.changesWhileLoading = [];
        state.requestId = null;
        // A failing hold request explains the loss itself, in createHold.rejected.
        if (!state.holding) noticeTaken(state, dropUnavailable(state));
      })
      .addCase(loadEvent.rejected, (state, { meta }) => {
        if (state.requestId === meta.requestId) state.requestId = null;
      })
      .addCase(createHold.pending, (state) => {
        state.holding = true;
        state.notice = null;
      })
      .addCase(createHold.fulfilled, (state, { payload }) => {
        state.holding = false;
        state.selectedIds = [];
        applyChange(state, { seatIds: payload.seatIds, state: 'held' });
      })
      .addCase(createHold.rejected, (state, { payload, error, meta }) => {
        state.holding = false;
        applyChange(state, { seatIds: payload?.data?.unavailableSeatIds ?? [], state: 'held' });
        const taken = dropUnavailable(state);
        if (taken) noticeTaken(state, taken);
        else {
          setNotice(state, meta.arg.eventId, {
            tone: 'error', title: 'The seats were not held', text: payload?.message ?? error.message,
          });
        }
      })
      .addCase(releaseHold.fulfilled, (state, { payload }) => {
        state.selectedIds = [];
        applyChange(state, { seatIds: payload.seatIds, state: 'available' });
        setNotice(state, payload.eventId, { tone: 'info', title: 'Your seats have been released' });
      })
      .addCase(holdExpired, (state, { payload }) => setNotice(state, payload.eventId, EXPIRED))
      .addCase(loadHold.fulfilled, (state, { payload }) => {
        if (payload.status === 'expired') setNotice(state, payload.eventId, EXPIRED);
        if (payload.status === 'released') {
          setNotice(state, payload.eventId, { tone: 'info', title: 'This hold was released' });
        }
      })
      .addCase(payForHold.fulfilled, (state, { payload }) => {
        if (payload.status !== 'refund_required') return;
        setNotice(state, state.eventId, {
          tone: 'error',
          title: 'No seats were booked',
          text: `${payload.refundReason}. Your payment will be refunded.`,
        });
      })
      .addCase(loggedOut, (state) => {
        state.selectedIds = [];
        state.notice = null;
      });
  },
});

export const { seatToggled, seatsChanged, noticeDismissed } = seatsSlice.actions;
export const seatsReducer = seatsSlice.reducer;

/** [{ row, price, seats: [...] }] in the order of the API. */
export const selectRows = createSelector(
  [(state) => state.seats.ids, (state) => state.seats.byId],
  (ids, byId) => {
    const rows = new Map();
    for (const id of ids) {
      const seat = byId[id];
      if (!rows.has(seat.row)) rows.set(seat.row, { row: seat.row, price: seat.price, seats: [] });
      rows.get(seat.row).seats.push(seat);
    }
    return [...rows.values()];
  },
);

export const selectSelectedSeats = createSelector(
  [(state) => state.seats.selectedIds, (state) => state.seats.byId],
  (ids, byId) => ids.map((id) => byId[id]),
);
