import { createAsyncThunk, createSlice, isAnyOf } from '@reduxjs/toolkit';
import { request } from '../../services/request.js';
import { loadSession } from './sessionStorage.js';

const authThunk = (name) =>
  createAsyncThunk(`auth/${name}`, async (values, { rejectWithValue }) => {
    try {
      return await request(`/auth/${name}`, { method: 'POST', body: values });
    } catch (err) {
      return rejectWithValue(err.message);
    }
  });

export const login = authThunk('login');
export const register = authThunk('register');

const authSlice = createSlice({
  name: 'auth',
  initialState: () => ({ session: loadSession(), expired: false, submitting: false, error: null }),
  reducers: {
    loggedOut(state) {
      state.session = null;
      state.expired = false;
    },
    /** The API rejected our token. */
    sessionExpired(state) {
      state.session = null;
      state.expired = true;
    },
    errorCleared(state) {
      state.error = null;
    },
  },
  extraReducers: (builder) => {
    builder
      .addMatcher(isAnyOf(login.pending, register.pending), (state) => {
        state.submitting = true;
        state.error = null;
      })
      .addMatcher(isAnyOf(login.fulfilled, register.fulfilled), (state, { payload }) => {
        state.submitting = false;
        state.expired = false;
        state.session = payload;
      })
      .addMatcher(isAnyOf(login.rejected, register.rejected), (state, { payload }) => {
        state.submitting = false;
        state.error = payload;
      });
  },
});

export const { loggedOut, sessionExpired, errorCleared } = authSlice.actions;
export const authReducer = authSlice.reducer;
export const selectSession = (state) => state.auth.session;
export const selectUser = (state) => state.auth.session?.user ?? null;
