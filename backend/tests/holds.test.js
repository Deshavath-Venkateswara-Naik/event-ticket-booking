import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { app } from '../src/app.js';
import { config } from '../src/config.js';
import { pool } from '../src/db.js';
import { resetDb } from './helpers/db.js';
import { createUser, eventInput } from './helpers/factories.js';

let organizer;
let ann;
let bob;
let event;
let seats; // seat ids in order: A1 to A10 (1500 each), then B1 to B5 (900 each)

const send = (method, path, user, body) => {
  const req = request(app)[method](path);
  if (user) req.set('Authorization', user.auth);
  return req.send(body);
};
const createEvent = async () => (await send('post', '/events', organizer, eventInput())).body;
const hold = (user, seatIds, eventId = event.id) =>
  send('post', `/events/${eventId}/holds`, user, { seatIds });
const release = (user, holdId) => send('delete', `/holds/${holdId}`, user);
const countStatus = (responses, status) => responses.filter((r) => r.status === status).length;

const heldSeatIds = async () =>
  (await pool.query(`SELECT id FROM seats WHERE state = 'held' ORDER BY id`)).rows.map((r) => r.id);
const countHolds = async () =>
  (await pool.query('SELECT count(*)::int AS n FROM holds')).rows[0].n;
async function expectNothingHeld() {
  expect(await heldSeatIds()).toEqual([]);
  expect(await countHolds()).toBe(0);
}

beforeEach(async () => {
  await resetDb();
  organizer = await createUser('organizer');
  ann = await createUser('customer');
  bob = await createUser('customer');
  event = await createEvent();
  seats = event.seats.map((s) => s.id);
});
afterAll(() => pool.end());

describe('POST /events/:id/holds', () => {
  test('holds the seats for 10 minutes and stores the total', async () => {
    const seatIds = [seats[0], seats[10]];
    const before = Date.now();
    const res = await hold(ann, seatIds);

    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      holdId: expect.any(String),
      eventId: event.id,
      seatIds,
      total: 2400,
      status: 'active',
      expiresAt: expect.any(String),
    });
    expect(config.holdDurationSeconds).toBe(600);
    expect(Math.abs(new Date(res.body.expiresAt) - before - 600_000)).toBeLessThan(5000);

    const { rows } = await pool.query('SELECT user_id, total, status FROM holds');
    expect(rows).toEqual([{ user_id: ann.id, total: 2400, status: 'active' }]);
    const { rows: held } = await pool.query(`SELECT id FROM seats WHERE hold_id = $1 AND state = 'held'`, [res.body.holdId]);
    expect(held.map((s) => s.id).sort()).toEqual([...seatIds].sort());
  });

  test('is all-or-nothing, and lists the unavailable seats', async () => {
    await hold(ann, [seats[0], seats[1]]);
    const res = await hold(bob, [seats[1], seats[2]]);

    expect(res.status).toBe(409);
    expect(res.body).toEqual({ error: expect.stringContaining('A2'), unavailableSeatIds: [seats[1]] });
    expect(await heldSeatIds()).toEqual([seats[0], seats[1]].sort());
    expect(await countHolds()).toBe(1);
  });

  test.each([
    ['no body', () => undefined],
    ['empty seatIds', () => ({ seatIds: [] })],
    ['duplicate ids', () => ({ seatIds: [seats[0], seats[0]] })],
    ['duplicate ids in different case', () => ({ seatIds: [seats[0], seats[0].toUpperCase()] })],
    ['an unknown id', () => ({ seatIds: [seats[0], randomUUID()] })],
    ['an id that is not a UUID', () => ({ seatIds: ['A1'] })],
  ])('returns 400 for %s', async (_, body) => {
    const res = await send('post', `/events/${event.id}/holds`, ann, body());
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: expect.any(String) });
    await expectNothingHeld();
  });

  test('returns 400 for a seat of another event', async () => {
    const other = await createEvent();
    expect((await hold(ann, [seats[0], other.seats[0].id])).status).toBe(400);
    await expectNothingHeld();
  });

  test('returns 409 for a cancelled event and 404 for an unknown one', async () => {
    expect((await hold(ann, [seats[0]], randomUUID())).status).toBe(404);
    await send('post', `/events/${event.id}/cancel`, organizer);
    expect((await hold(ann, [seats[0]])).status).toBe(409);
    await expectNothingHeld();
  });

  test('is for customers only', async () => {
    expect((await hold(null, [seats[0]])).status).toBe(401);
    expect((await hold(organizer, [seats[0]])).status).toBe(403);
    await expectNothingHeld();
  });
});

describe('limit of 6 seats per event', () => {
  test('Required test 5: counts seats across separate requests', async () => {
    expect((await hold(ann, seats.slice(0, 4))).status).toBe(201);
    expect((await hold(ann, seats.slice(4, 7))).status).toBe(409);
    expect(await heldSeatIds()).toHaveLength(4);
    expect((await hold(ann, seats.slice(4, 6))).status).toBe(201);
    expect((await hold(ann, [seats[6]])).status).toBe(409);
    expect(await heldSeatIds()).toHaveLength(6);
  });

  test('rejects 7 seats in one request', async () => {
    expect((await hold(ann, seats.slice(0, 7))).status).toBe(409);
    await expectNothingHeld();
  });

  test('applies to each event and each customer separately', async () => {
    const other = await createEvent();
    await hold(ann, seats.slice(0, 6));
    expect((await hold(ann, [other.seats[0].id], other.id)).status).toBe(201);
    expect((await hold(bob, seats.slice(6, 12))).status).toBe(201);
  });

  test('does not count released or expired holds', async () => {
    const first = (await hold(ann, seats.slice(0, 6))).body;
    await release(ann, first.holdId);
    await hold(ann, seats.slice(0, 6));
    await pool.query(`UPDATE holds SET expires_at = now() - interval '1 second'`);
    expect((await hold(ann, seats.slice(6, 12))).status).toBe(201);
  });
});

describe('simultaneous requests', () => {
  test('Required test 1: 20 customers, one seat: exactly one 201 and 19 409', async () => {
    const customers = await Promise.all(Array.from({ length: 20 }, () => createUser('customer')));
    const results = await Promise.all(customers.map((c) => hold(c, [seats[0]])));

    expect(countStatus(results, 201)).toBe(1);
    expect(countStatus(results, 409)).toBe(19);
    expect(await heldSeatIds()).toEqual([seats[0]]);
    expect(await countHolds()).toBe(1);
  });

  test('Required test 5: parallel requests cannot pass the limit either', async () => {
    const results = await Promise.all(seats.slice(0, 12).map((id) => hold(ann, [id])));
    expect(countStatus(results, 201)).toBe(6);
    expect(countStatus(results, 409)).toBe(6);
    expect(await heldSeatIds()).toHaveLength(6);
  });

  test('overlapping seats in opposite order do not deadlock', async () => {
    const customers = await Promise.all(Array.from({ length: 20 }, () => createUser('customer')));
    const wanted = seats.slice(0, 6);
    const reversed = [...wanted].reverse();
    const results = await Promise.all(customers.map((c, i) => hold(c, i % 2 ? wanted : reversed)));
    expect(countStatus(results, 201)).toBe(1);
    expect(countStatus(results, 409)).toBe(19);
  });

  test('holding and releasing the same seats at once never corrupts them', async () => {
    const customers = await Promise.all(Array.from({ length: 8 }, () => createUser('customer')));
    const statuses = [];
    await Promise.all(customers.map(async (customer, i) => {
      const wanted = i % 2 ? seats.slice(0, 5) : seats.slice(2, 7).reverse();
      for (let round = 0; round < 10; round += 1) {
        const res = await hold(customer, wanted);
        statuses.push(res.status);
        if (res.status === 201) statuses.push((await release(customer, res.body.holdId)).status);
      }
    }));
    expect(new Set(statuses)).toEqual(new Set([200, 201, 409]));
    expect(await heldSeatIds()).toEqual([]);
  });
});

describe('DELETE /holds/:id', () => {
  let created;
  beforeEach(async () => { created = (await hold(ann, seats.slice(0, 2))).body; });

  test('releases the hold, so someone else can take the seats', async () => {
    const res = await release(ann, created.holdId);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ holdId: created.holdId, status: 'released' });
    expect(res.body.seatIds.sort()).toEqual([...created.seatIds].sort());
    expect((await hold(bob, created.seatIds)).status).toBe(201);
  });

  test('a second release returns 409 and leaves the new owner alone', async () => {
    await release(ann, created.holdId);
    await hold(bob, created.seatIds);
    expect((await release(ann, created.holdId)).status).toBe(409);
    expect(await heldSeatIds()).toEqual([...created.seatIds].sort());
  });

  test('checks who is asking', async () => {
    expect((await release(null, created.holdId)).status).toBe(401);
    expect((await release(organizer, created.holdId)).status).toBe(403);
    expect((await release(bob, created.holdId)).status).toBe(403);
    expect((await release(ann, randomUUID())).status).toBe(404);
    expect((await release(ann, 'not-a-uuid')).status).toBe(404);
    expect(await heldSeatIds()).toHaveLength(2);
  });
});

describe('GET /holds/:id', () => {
  test('returns the hold to its owner only', async () => {
    const created = (await hold(ann, seats.slice(0, 2))).body;
    const res = await send('get', `/holds/${created.holdId}`, ann);
    expect(res.status).toBe(200);
    expect(res.body).toEqual(created);
    expect((await send('get', `/holds/${created.holdId}`, bob)).status).toBe(403);
    expect((await send('get', `/holds/${randomUUID()}`, ann)).status).toBe(404);
  });

  test('reports a hold past its time as expired', async () => {
    const created = (await hold(ann, [seats[0]])).body;
    await pool.query(`UPDATE holds SET expires_at = now() - interval '1 second'`);
    expect((await send('get', `/holds/${created.holdId}`, ann)).body.status).toBe('expired');
  });
});
