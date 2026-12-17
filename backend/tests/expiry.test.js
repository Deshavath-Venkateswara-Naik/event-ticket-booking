import { jest } from '@jest/globals';
import request from 'supertest';
import { app } from '../src/app.js';
import { pool } from '../src/db.js';
import { seatUpdates } from '../src/events/seatUpdates.js';
import { expireHolds, startExpiryJob } from '../src/holds/expiryJob.js';
import { resetDb } from './helpers/db.js';
import { createUser, eventInput } from './helpers/factories.js';

let organizer;
let ann;
let bob;
let event;
let seats;
let announcements;
// Holding seats announces them as well, which is not what these tests are about.
const record = (change) => {
  if (change.state === 'available') announcements.push(change);
};

const post = (path, user, body) =>
  request(app).post(path).set('Authorization', user.auth).send(body);
const createEvent = async () => (await post('/events', organizer, eventInput())).body;
const hold = (user, seatIds, eventId = event.id) =>
  post(`/events/${eventId}/holds`, user, { seatIds });
const makeOverdue = (holdId) =>
  pool.query(`UPDATE holds SET expires_at = now() - interval '1 second' WHERE id = $1`, [holdId]);
const holdStatus = async (holdId) =>
  (await pool.query('SELECT status FROM holds WHERE id = $1', [holdId])).rows[0].status;
const seatStates = async (ids) =>
  (await pool.query('SELECT state, hold_id FROM seats WHERE id = ANY($1)', [ids])).rows;
async function overdueHold(user, seatIds, eventId) {
  const { holdId } = (await hold(user, seatIds, eventId)).body;
  await makeOverdue(holdId);
  return holdId;
}

beforeEach(async () => {
  await resetDb();
  organizer = await createUser('organizer');
  ann = await createUser('customer');
  bob = await createUser('customer');
  event = await createEvent();
  seats = event.seats.map((s) => s.id);
  announcements = [];
  seatUpdates.on('changed', record);
});
afterEach(() => {
  seatUpdates.off('changed', record);
  jest.restoreAllMocks();
});
afterAll(() => pool.end());

test('frees the seats of an overdue hold, and another customer can take them', async () => {
  const holdId = await overdueHold(ann, seats.slice(0, 2));
  expect((await hold(bob, seats.slice(0, 2))).status).toBe(409);

  expect(await expireHolds()).toBe(1);

  expect(await holdStatus(holdId)).toBe('expired');
  expect(await seatStates(seats.slice(0, 2))).toEqual([
    { state: 'available', hold_id: null },
    { state: 'available', hold_id: null },
  ]);
  expect((await hold(bob, seats.slice(0, 2))).status).toBe(201);
});

test('leaves current, released and paid holds alone', async () => {
  const current = (await hold(ann, [seats[0]])).body.holdId;
  const released = (await hold(ann, [seats[1]])).body.holdId;
  await request(app).delete(`/holds/${released}`).set('Authorization', ann.auth);
  const paid = (await hold(ann, [seats[2]])).body.holdId;
  await pool.query(`UPDATE seats SET state = 'sold' WHERE hold_id = $1`, [paid]);
  await pool.query(`UPDATE holds SET status = 'consumed' WHERE id = $1`, [paid]);
  await makeOverdue(released);
  await makeOverdue(paid);

  announcements = [];

  expect(await expireHolds()).toBe(0);

  expect(await holdStatus(current)).toBe('active');
  expect(await holdStatus(released)).toBe('released');
  expect(await holdStatus(paid)).toBe('consumed');
  expect(await seatStates([seats[2]])).toEqual([{ state: 'sold', hold_id: paid }]);
  expect(announcements).toEqual([]);
});

test('never touches a sold seat, even if its hold is still active', async () => {
  const holdId = await overdueHold(ann, seats.slice(0, 2));
  await pool.query(`UPDATE seats SET state = 'sold' WHERE id = $1`, [seats[0]]);

  await expireHolds();

  expect(await seatStates([seats[0]])).toEqual([{ state: 'sold', hold_id: holdId }]);
  expect(await seatStates([seats[1]])).toEqual([{ state: 'available', hold_id: null }]);
});

test('running twice in a row changes nothing more', async () => {
  await overdueHold(ann, [seats[0]]);
  expect(await expireHolds()).toBe(1);
  expect(await expireHolds()).toBe(0);
  expect(announcements).toHaveLength(1);
});

test('several runs at once expire each hold exactly once', async () => {
  for (let i = 0; i < 6; i += 1) await overdueHold(i % 2 ? ann : bob, [seats[i]]);
  const errors = jest.spyOn(console, 'error').mockImplementation(() => {});

  const counts = await Promise.all(Array.from({ length: 5 }, () => expireHolds()));

  expect(counts.reduce((a, b) => a + b)).toBe(6);
  expect(announcements.flatMap((a) => a.seatIds).sort()).toEqual(seats.slice(0, 6).sort());
  expect(errors).not.toHaveBeenCalled();
});

test('announces the freed seats once per event', async () => {
  const other = await createEvent();
  await overdueHold(ann, [seats[0]]);
  await overdueHold(bob, [seats[1]]);
  await overdueHold(ann, [other.seats[0].id], other.id);

  await expireHolds();

  expect(announcements).toHaveLength(2);
  expect(announcements).toEqual(expect.arrayContaining([
    { eventId: event.id, seatIds: [seats[0], seats[1]], state: 'available' },
    { eventId: other.id, seatIds: [other.seats[0].id], state: 'available' },
  ]));
});

test('skips a hold that another transaction has locked', async () => {
  const holdId = await overdueHold(ann, [seats[0]]);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT 1 FROM holds WHERE id = $1 FOR UPDATE', [holdId]);
    expect(await expireHolds()).toBe(0);
  } finally {
    await client.query('ROLLBACK');
    client.release();
  }
  expect(await expireHolds()).toBe(1);
});

test('the timer logs each run and keeps going after a failed one', async () => {
  const holdId = await overdueHold(ann, [seats[0]]);
  const log = jest.spyOn(console, 'log').mockImplementation(() => {});
  const error = jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.spyOn(pool, 'query').mockRejectedValueOnce(new Error('database is down'));

  const logged = new Promise((resolve) => { log.mockImplementation(resolve); });
  const stop = startExpiryJob(20);
  const firstLog = await logged;
  stop();

  expect(error).toHaveBeenCalledTimes(1);
  expect(firstLog).toBe('Expiry job: expired 1 hold(s)');
  expect(await holdStatus(holdId)).toBe('expired');
});
