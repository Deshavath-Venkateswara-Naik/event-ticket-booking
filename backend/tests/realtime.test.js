import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import jwt from 'jsonwebtoken';
import { io as connectClient } from 'socket.io-client';
import request from 'supertest';
import { app } from '../src/app.js';
import { config } from '../src/config.js';
import { pool } from '../src/db.js';
import { expireHolds } from '../src/holds/expiryJob.js';
import { attachSocketServer } from '../src/realtime/socketServer.js';
import { resetDb } from './helpers/db.js';
import { createUser, eventInput } from './helpers/factories.js';

const MESSAGES = ['seat:held', 'seat:released', 'seat:sold'];

let server;
let io;
let url;
let clients;
let organizer;
let ann;
let bob;
let event;
let seatIds;

const send = (method, path, user, body) =>
  request(server)[method](path).set('Authorization', user.auth).send(body);
const createEvent = async () => (await send('post', '/events', organizer, eventInput())).body;
const hold = (user, ids = seatIds, eventId = event.id) =>
  send('post', `/events/${eventId}/holds`, user, { seatIds: ids });

function open(token) {
  const socket = connectClient(url, { auth: { token }, reconnection: false, forceNew: true });
  socket.received = [];
  socket.onAny((name, payload) => socket.received.push({ name, payload }));
  clients.push(socket);
  return socket;
}
/** Resolves with 'connected', or with the error message of a refused handshake. */
const outcome = (socket) => new Promise((resolve) => {
  socket.on('connect', () => resolve('connected'));
  socket.on('connect_error', (err) => resolve(err.message));
});
async function viewer(user, eventId = event.id) {
  const socket = open(user.auth.replace('Bearer ', ''));
  expect(await outcome(socket)).toBe('connected');
  expect(await socket.timeout(1000).emitWithAck('event:join', { eventId })).toEqual({ ok: true });
  return socket;
}
const nextMessage = (socket, name) => new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error(`No ${name} within 1 second`)), 1000);
  socket.once(name, (payload) => { clearTimeout(timer); resolve(payload); });
});
/** Messages arrive in order, so after this round trip all earlier ones are in. */
const settle = (socket) => socket.timeout(1000).emitWithAck('event:leave', { eventId: randomUUID() });

beforeAll(async () => {
  server = createServer(app);
  io = attachSocketServer(server);
  await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
  url = `http://127.0.0.1:${server.address().port}`;
});
afterAll(async () => {
  await io.close();
  await pool.end();
});
beforeEach(async () => {
  clients = [];
  await resetDb();
  organizer = await createUser('organizer');
  ann = await createUser('customer');
  bob = await createUser('customer');
  event = await createEvent();
  seatIds = event.seats.slice(0, 2).map((s) => s.id);
});
afterEach(() => clients.forEach((socket) => socket.disconnect()));

describe('handshake', () => {
  const sign = (secret, options) => jwt.sign({ role: 'customer' }, secret, { subject: randomUUID(), ...options });
  test.each([
    ['missing', undefined],
    ['invalid', 'nonsense'],
    ['signed with another secret', sign('other-secret')],
    ['expired', sign(config.jwtSecret, { expiresIn: -1 })],
  ])('is refused when the token is %s', async (_, token) => {
    const socket = open(token);
    expect(await outcome(socket)).toMatch(/log in/);
    expect(socket.connected).toBe(false);
  });
});

describe('joining', () => {
  test.each([
    ['an unknown event', { eventId: randomUUID() }],
    ['an id that is not a UUID', { eventId: 'nope' }],
    ['an object as id', { eventId: { a: 1 } }],
    ['null', null],
    ['no payload fields', {}],
  ])('%s returns an error, and the server keeps working', async (_, payload) => {
    const socket = await viewer(ann);
    expect(await socket.timeout(1000).emitWithAck('event:join', payload)).toEqual({ error: expect.any(String) });
    // Without an acknowledgement callback, or with no arguments at all.
    socket.emit('event:join', payload);
    socket.emit('event:join');
    expect(await socket.timeout(1000).emitWithAck('event:join', { eventId: event.id })).toEqual({ ok: true });
  });
});

describe('seat changes', () => {
  test('when A holds a seat, B sees seat:held within 1 second', async () => {
    const a = await viewer(ann);
    const b = await viewer(bob);
    const seenByBoth = Promise.all([nextMessage(a, 'seat:held'), nextMessage(b, 'seat:held')]);
    expect((await hold(ann)).status).toBe(201);
    // Exactly these fields: no user, email or hold id.
    const expected = { eventId: event.id, seatIds, state: 'held' };
    expect(await seenByBoth).toEqual([expected, expected]);
  });

  test('a release and an expiry both send seat:released', async () => {
    const b = await viewer(bob);
    const { holdId } = (await hold(ann)).body;

    let message = nextMessage(b, 'seat:released');
    await send('delete', `/holds/${holdId}`, ann);
    let payload = await message;
    expect(Object.keys(payload).sort()).toEqual(['eventId', 'seatIds', 'state']);
    expect(payload.state).toBe('available');
    expect([...payload.seatIds].sort()).toEqual([...seatIds].sort());

    await hold(ann);
    await pool.query(`UPDATE holds SET expires_at = now() - interval '1 second'`);
    message = nextMessage(b, 'seat:released');
    await expireHolds();
    payload = await message;
    expect(Object.keys(payload).sort()).toEqual(['eventId', 'seatIds', 'state']);
    expect(payload.state).toBe('available');
    expect([...payload.seatIds].sort()).toEqual([...seatIds].sort());
  });

  test('a confirmed payment sends seat:sold once', async () => {
    const b = await viewer(bob);
    const { holdId } = (await hold(ann)).body;
    const { paymentId } = (await send('post', '/payments', ann, { holdId })).body;
    const complete = () => send('post', `/mock-provider/payments/${paymentId}/complete`, ann);

    const message = nextMessage(b, 'seat:sold');
    await complete();
    const payload = await message;
    expect(Object.keys(payload).sort()).toEqual(['eventId', 'seatIds', 'state']);
    expect(payload.state).toBe('sold');
    expect([...payload.seatIds].sort()).toEqual([...seatIds].sort());

    await complete();
    await settle(b);
    expect(b.received.map((m) => m.name)).toEqual(['seat:held', 'seat:sold']);
  });

  test('a refused hold sends nothing', async () => {
    await hold(ann, [seatIds[0]]);
    const b = await viewer(bob);
    expect((await hold(bob, seatIds)).status).toBe(409);
    await settle(b);
    expect(b.received).toEqual([]);
  });

  test('the change is already saved when the message arrives', async () => {
    const b = await viewer(bob);
    const states = nextMessage(b, 'seat:held').then(async () =>
      (await pool.query('SELECT state FROM seats WHERE id = ANY($1)', [seatIds])).rows);
    await hold(ann);
    expect(await states).toEqual([{ state: 'held' }, { state: 'held' }]);
  });

  test('reaches only the room of that event, and stops after leaving', async () => {
    const other = await createEvent();
    const elsewhere = await viewer(bob, other.id);
    const left = await viewer(bob);
    await left.timeout(1000).emitWithAck('event:leave', { eventId: event.id });

    await hold(ann);
    await Promise.all([settle(elsewhere), settle(left)]);

    for (const socket of [elsewhere, left]) {
      expect(socket.received.filter((m) => MESSAGES.includes(m.name))).toEqual([]);
    }
  });
});
