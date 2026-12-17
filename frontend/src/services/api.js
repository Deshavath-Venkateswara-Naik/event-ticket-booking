import { createApi } from '@reduxjs/toolkit/query/react';
import { sessionExpired } from '../features/auth/authSlice.js';
import { request } from './request.js';

/** Adds the JWT to every call, and ends the session when the API rejects it. */
async function baseQuery(args, { getState, dispatch, signal }) {
  const { path, ...options } = typeof args === 'string' ? { path: args } : args;
  const { token } = getState().auth.session ?? {};
  try {
    return { data: await request(path, { ...options, token, signal }) };
  } catch (err) {
    if (err.status === 401) dispatch(sessionExpired());
    return { error: { status: err.status, message: err.message, data: err.data } };
  }
}

// Features add their endpoints with api.injectEndpoints().
export const api = createApi({ baseQuery, endpoints: () => ({}) });
