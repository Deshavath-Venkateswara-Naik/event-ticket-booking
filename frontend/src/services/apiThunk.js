import { createAsyncThunk } from '@reduxjs/toolkit';
import { sessionExpired } from '../features/auth/authSlice.js';
import { ApiError, request } from './request.js';

/**
 * createAsyncThunk for API calls. `run(arg, call, thunkApi)` makes requests with
 * call(path, options), which adds the JWT. An API error rejects the thunk with
 * { status, message, data }, and a 401 ends the session.
 */
export function apiThunk(type, run, options) {
  return createAsyncThunk(type, async (arg, thunkApi) => {
    const { dispatch, getState, rejectWithValue, signal } = thunkApi;
    const call = (path, callOptions) =>
      request(path, { ...callOptions, signal, token: getState().auth.session?.token });
    try {
      return await run(arg, call, thunkApi);
    } catch (err) {
      if (!(err instanceof ApiError)) throw err;
      if (err.status === 401) dispatch(sessionExpired());
      return rejectWithValue({ status: err.status, message: err.message, data: err.data });
    }
  }, options);
}
