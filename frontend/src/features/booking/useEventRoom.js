import { useEffect, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { io } from 'socket.io-client';
import { selectSession, sessionExpired } from '../auth/authSlice.js';
import { seatsChanged } from './seatsSlice.js';
import { loadEvent } from './thunks.js';

const STATE_FOR_MESSAGE = {
  'seat:held': 'held',
  'seat:released': 'available',
  'seat:sold': 'sold',
};

/**
 * Keeps the seats of an event up to date while the page is open. Returns
 * 'off' (not logged in), 'connecting' or 'live'.
 */
export function useEventRoom(eventId) {
  const dispatch = useDispatch();
  const token = useSelector(selectSession)?.token;
  const [isLive, setIsLive] = useState(false);

  useEffect(() => {
    if (!token) return undefined;
    const socket = io(import.meta.env.VITE_API_URL, { auth: { token } });

    // Runs on the first connection and on every reconnection. Messages missed in
    // between are lost, so the seats are loaded again after joining.
    socket.on('connect', () => {
      socket.emit('event:join', { eventId }, (reply) => {
        if (reply.error) return;
        setIsLive(true);
        dispatch(loadEvent(eventId));
      });
    });
    socket.on('disconnect', () => setIsLive(false));
    socket.on('connect_error', () => {
      setIsLive(false);
      // Not active means that the server refused the token, so it will not retry.
      if (!socket.active) dispatch(sessionExpired());
    });
    for (const [message, state] of Object.entries(STATE_FOR_MESSAGE)) {
      socket.on(message, ({ eventId: id, seatIds }) => dispatch(seatsChanged({ eventId: id, seatIds, state })));
    }

    return () => {
      socket.disconnect();
      setIsLive(false);
    };
  }, [dispatch, eventId, token]);

  if (!token) return 'off';
  return isLive ? 'live' : 'connecting';
}
