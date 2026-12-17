import { configureStore } from '@reduxjs/toolkit';
import { authReducer, selectSession } from '../features/auth/authSlice.js';
import { saveSession } from '../features/auth/sessionStorage.js';
import { api } from '../services/api.js';

export const store = configureStore({
  reducer: {
    auth: authReducer,
    [api.reducerPath]: api.reducer,
  },
  middleware: (getDefaultMiddleware) => getDefaultMiddleware().concat(api.middleware),
});

// Keep the session across reloads, and drop cached data when the user changes.
let session = selectSession(store.getState());
store.subscribe(() => {
  const next = selectSession(store.getState());
  if (next === session) return;
  session = next;
  saveSession(next);
  store.dispatch(api.util.resetApiState());
});
