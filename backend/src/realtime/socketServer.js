import { Server } from 'socket.io';
import { z } from 'zod';
import { verifyToken } from '../auth/token.js';
import { config } from '../config.js';
import { pool } from '../db.js';
import { seatUpdates } from '../events/seatUpdates.js';

const MESSAGE_FOR_STATE = {
  held: 'seat:held',
  available: 'seat:released',
  sold: 'seat:sold',
};

const roomOf = (eventId) => `event:${eventId}`;

/** Returns the event id in lower case, as PostgreSQL writes it, or null. */
function parseEventId(payload) {
  const result = z.guid().toLowerCase().safeParse(payload?.eventId);
  return result.success ? result.data : null;
}

async function joinEvent(socket, payload) {
  const eventId = parseEventId(payload);
  const { rowCount } = eventId
    ? await pool.query('SELECT 1 FROM events WHERE id = $1', [eventId])
    : { rowCount: 0 };
  if (rowCount === 0) return { error: 'Event not found' };
  await socket.join(roomOf(eventId));
  return { ok: true };
}

async function leaveEvent(socket, payload) {
  const eventId = parseEventId(payload);
  if (!eventId) return { error: 'Event not found' };
  await socket.leave(roomOf(eventId));
  return { ok: true };
}

/**
 * Runs a handler and sends its result as the acknowledgement. The client
 * controls every argument, and an error thrown here would crash the process.
 */
function withAck(socket, handler) {
  return async (payload, ack) => {
    let result;
    try {
      result = await handler(socket, payload);
    } catch (err) {
      console.error('Socket handler failed', err);
      result = { error: 'Something went wrong. Please try again.' };
    }
    if (typeof ack === 'function') ack(result);
  };
}

/** Adds Socket.IO to the HTTP server and forwards seat changes to event rooms. */
export function attachSocketServer(httpServer) {
  const io = new Server(httpServer, { cors: { origin: config.corsOrigin } });

  io.use((socket, next) => {
    try {
      verifyToken(socket.handshake.auth.token);
      next();
    } catch (err) {
      next(err);
    }
  });

  io.on('connection', (socket) => {
    socket.on('event:join', withAck(socket, joinEvent));
    socket.on('event:leave', withAck(socket, leaveEvent));
  });

  // Only these fields are sent: nothing about who holds or bought the seats.
  const forward = ({ eventId, seatIds, state }) =>
    io.to(roomOf(eventId)).emit(MESSAGE_FOR_STATE[state], { eventId, seatIds, state });
  seatUpdates.on('changed', forward);
  httpServer.on('close', () => seatUpdates.off('changed', forward));

  return io;
}
