import request from 'supertest';
import { app } from '../src/app.js';
import { pool, withTransaction } from '../src/db.js';
import { createEvent } from '../src/events/createEvent.js';
import { resetDb } from './helpers/db.js';
import { createUser, eventInput } from './helpers/factories.js';

const search = (query = {}) => request(app).get('/events').query(query);
const names = (res) => res.body.items.map((e) => e.name);

beforeAll(async () => {
  await resetDb();
  const organizer = await createUser('organizer');
  const add = (name, city, startsAt, description) =>
    withTransaction((client) =>
      createEvent(client, organizer.id, eventInput({ name, city, startsAt, description })));
  // Deliberately not in date order.
  await add('Comedy Special', 'Pune', '2099-03-10T18:00:00Z', 'Stand-up, with a jazz trio in the break.');
  await add('Jazz Night', 'Hyderabad', '2099-04-10T18:00:00Z', 'Live bands.');
  await add('Rock Festival', 'Hyderabad', '2099-02-10T23:30:00Z', 'Loud guitars.');
});
afterAll(() => pool.end());

test('is public, ordered by startsAt, and returns the agreed shape', async () => {
  const res = await search();
  expect(res.status).toBe(200);
  expect(res.body).toMatchObject({ page: 1, limit: 20, total: 3 });
  expect(names(res)).toEqual(['Rock Festival', 'Comedy Special', 'Jazz Night']);
  expect(res.body.items[0]).toEqual({
    id: expect.any(String),
    name: 'Rock Festival',
    venue: 'Town Hall',
    city: 'Hyderabad',
    startsAt: '2099-02-10T23:30:00.000Z',
    status: 'active',
    startingPrice: 900,
    seatsLeft: 15,
  });
});

describe('q', () => {
  test('searches name and description, most relevant first', async () => {
    // By date alone, Comedy Special would come first.
    expect(names(await search({ q: 'jazz' }))).toEqual(['Jazz Night', 'Comedy Special']);
  });

  test('matches other forms of a word', async () => {
    expect(names(await search({ q: 'guitar' }))).toEqual(['Rock Festival']);
  });

  test('combines with the filters', async () => {
    expect(names(await search({ q: 'jazz', city: 'Pune' }))).toEqual(['Comedy Special']);
  });

  test.each([
    `'; DROP TABLE events; --`,
    `' OR '1'='1`,
    `& | ! ( ) : * \\ "`,
    'null\0byte',
    'the',
  ])('treats %j as plain text', async (text) => {
    for (const query of [{ q: text }, { city: text }]) {
      const res = await search(query);
      expect(res.status).toBe(200);
      expect(res.body.items).toEqual([]);
    }
    expect((await search()).body.total).toBe(3);
  });
});

test('an injection string around a real word finds only that word', async () => {
  // As SQL this would match every event. As a search it means "jazz or 1=1".
  const res = await search({ q: `jazz') OR 1=1 --` });
  expect(res.status).toBe(200);
  expect(names(res)).toEqual(['Jazz Night', 'Comedy Special']);
});

describe('filters', () => {
  test('city is an exact match', async () => {
    expect(names(await search({ city: 'Hyderabad' }))).toEqual(['Rock Festival', 'Jazz Night']);
    expect(names(await search({ city: 'Hyder' }))).toEqual([]);
  });

  test('from and to are inclusive', async () => {
    const at = '2099-03-10T18:00:00Z';
    expect(names(await search({ from: at, to: at }))).toEqual(['Comedy Special']);
    expect(names(await search({ from: '2099-03-10T18:00:01Z' }))).toEqual(['Jazz Night']);
    expect(names(await search({ to: '2099-03-10T17:59:59Z' }))).toEqual(['Rock Festival']);
  });

  test('a plain date covers the whole day', async () => {
    expect(names(await search({ from: '2099-02-10', to: '2099-02-10' }))).toEqual(['Rock Festival']);
  });

  test('empty parameters are ignored', async () => {
    const res = await search({ q: '', city: '', from: '', to: '', page: '', limit: '' });
    expect(res.status).toBe(200);
    expect(res.body.total).toBe(3);
  });
});

describe('pagination', () => {
  test('splits the results and keeps the full total', async () => {
    const first = await search({ limit: 2 });
    const second = await search({ limit: 2, page: 2 });
    const beyond = await search({ limit: 2, page: 3 });
    expect(names(first)).toEqual(['Rock Festival', 'Comedy Special']);
    expect(names(second)).toEqual(['Jazz Night']);
    expect(second.body).toMatchObject({ page: 2, limit: 2, total: 3 });
    expect(beyond.body).toMatchObject({ items: [], total: 3 });
  });
});

test.each([
  'page=0', 'page=-1', 'page=1.5', 'page=abc', 'page=1e3', 'page=99999999999999999999',
  'limit=0', 'limit=101', 'limit=abc',
  'from=yesterday', 'from=2099-02-30', 'from=0000-01-01', 'to=2099-13-01', 'to=2099-01-01T00:00:00',
  'from=2099-02-01&to=2099-01-01',
  'q=a&q=b',
])('returns 400 for %s', async (query) => {
  const res = await request(app).get(`/events?${query}`);
  expect(res.status).toBe(400);
  expect(res.body).toEqual({ error: expect.any(String) });
});
