import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { app } from '../src/app.js';
import { pool, withTransaction } from '../src/db.js';
import { createEvent } from '../src/events/createEvent.js';
import { resetDb } from './helpers/db.js';
import { createUser, eventInput } from './helpers/factories.js';

let owner;
let otherOrganizer;
let customer;

const send = (method, path, user, body) => {
  const req = request(app)[method](path);
  if (user) req.set('Authorization', user.auth);
  return req.send(body);
};
const create = (user = owner, body = eventInput()) => send('post', '/events', user, body);
const countRows = async (table) =>
  (await pool.query(`SELECT count(*)::int AS n FROM ${table}`)).rows[0].n;

beforeEach(async () => {
  await resetDb();
  owner = await createUser('organizer');
  otherOrganizer = await createUser('organizer');
  customer = await createUser('customer');
});
afterAll(() => pool.end());

describe('POST /events', () => {
  test('creates the event and every seat, all available', async () => {
    const res = await create();

    expect(res.status).toBe(201);
    const { layout, ...details } = eventInput();
    expect(res.body).toMatchObject({ ...details, organizerId: owner.id, status: 'active' });
    expect(res.body.seats.map((s) => `${s.row}${s.number}`)).toEqual([
      'A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7', 'A8', 'A9', 'A10', 'B1', 'B2', 'B3', 'B4', 'B5',
    ]);
    expect(res.body.seats.every((s) => s.state === 'available')).toBe(true);
    expect(res.body.seats.every((s) => s.price === (s.row === 'A' ? 1500 : 900))).toBe(true);
  });

  test('leaves no event behind if seat creation fails', async () => {
    // Skips validation, so the database rejects the duplicate seats.
    const row = { row: 'A', seats: 2, price: 100 };
    await expect(
      withTransaction((client) => createEvent(client, owner.id, eventInput({ layout: [row, row] }))),
    ).rejects.toThrow(/duplicate key/);
    expect(await countRows('events')).toBe(0);
    expect(await countRows('seats')).toBe(0);
  });

  const row = (overrides) => ({ layout: [{ row: 'A', seats: 10, price: 1500, ...overrides }] });
  test.each([
    ...['name', 'venue', 'city', 'startsAt', 'description', 'layout'].map((field) => [
      `missing ${field}`, { [field]: undefined },
    ]),
    ['blank name', { name: '   ' }],
    ['NUL character', { name: 'a\0b' }],
    ['startsAt in the past', { startsAt: '2020-01-01T00:00:00Z' }],
    ['startsAt that is not a date', { startsAt: 'tomorrow' }],
    ['startsAt without a time zone', { startsAt: '2099-01-01T00:00:00' }],
    ['empty layout', { layout: [] }],
    ['layout row that is null', { layout: [null] }],
    ['duplicate row labels', { layout: [...row().layout, ...row().layout] }],
    ['lower case row label', row({ row: 'a' })],
    ['seats below 1', row({ seats: 0 })],
    ['non-integer seats', row({ seats: 1.5 })],
    ['negative price', row({ price: -1 })],
    ['non-integer price', row({ price: 10.5 })],
    ['price as text', row({ price: '1500' })],
  ])('returns 400 for %s', async (_, overrides) => {
    const res = await create(owner, eventInput(overrides));
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: expect.any(String) });
    expect(await countRows('events')).toBe(0);
  });

  test('is for organizers only', async () => {
    expect((await create(null)).status).toBe(401);
    expect((await create(customer)).status).toBe(403);
  });
});

describe('GET /events/:id', () => {
  test('is public and returns the event with its seats', async () => {
    const created = (await create()).body;
    const res = await send('get', `/events/${created.id}`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual(created);
    expect(Object.keys(res.body.seats[0]).sort()).toEqual(['id', 'number', 'price', 'row', 'state']);
  });

  test.each([randomUUID(), 'not-a-uuid'])('returns 404 for unknown id %s', async (id) => {
    const res = await send('get', `/events/${id}`);
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: expect.any(String) });
  });
});

describe('PUT /events/:id', () => {
  let event;
  beforeEach(async () => { event = (await create()).body; });
  const update = (user, body, id = event.id) => send('put', `/events/${id}`, user, body);

  test('updates the details and leaves the seats alone', async () => {
    const changes = {
      name: 'Blues Night', venue: 'Arena', city: 'Pune', startsAt: '2099-02-01T18:00:00.000Z', description: '',
    };
    const res = await update(owner, changes);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ...event, ...changes });
  });

  test('keeps fields that are not sent', async () => {
    const res = await update(owner, { name: 'Blues Night' });
    expect(res.body).toEqual({ ...event, name: 'Blues Night' });
  });

  test.each([
    ['startsAt in the past', { startsAt: '2020-01-01T00:00:00Z' }],
    ['a null field', { name: null }],
    ['no fields', {}],
    ['a layout', { name: 'New', layout: eventInput().layout }],
  ])('returns 400 for %s', async (_, body) => {
    expect((await update(owner, body)).status).toBe(400);
  });

  test('checks who is asking', async () => {
    const body = { name: 'Hijacked' };
    expect((await update(null, body)).status).toBe(401);
    expect((await update(customer, body)).status).toBe(403);
    expect((await update(otherOrganizer, body)).status).toBe(403);
    expect((await update(owner, body, randomUUID())).status).toBe(404);
    expect((await send('get', `/events/${event.id}`)).body.name).toBe(event.name);
  });
});

describe('POST /events/:id/cancel', () => {
  let event;
  beforeEach(async () => { event = (await create()).body; });
  const cancel = (user, id = event.id) => send('post', `/events/${id}/cancel`, user);

  test('cancels the event, and can be repeated', async () => {
    for (let i = 0; i < 2; i += 1) {
      const res = await cancel(owner);
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ ...event, status: 'cancelled' });
    }
    expect((await send('get', `/events/${event.id}`)).body.status).toBe('cancelled');
  });

  test('a cancelled event cannot be edited', async () => {
    await cancel(owner);
    expect((await send('put', `/events/${event.id}`, owner, { name: 'New' })).status).toBe(409);
  });

  test('checks who is asking', async () => {
    expect((await cancel(null)).status).toBe(401);
    expect((await cancel(customer)).status).toBe(403);
    expect((await cancel(otherOrganizer)).status).toBe(403);
    expect((await cancel(owner, randomUUID())).status).toBe(404);
    expect((await send('get', `/events/${event.id}`)).body.status).toBe('active');
  });
});
