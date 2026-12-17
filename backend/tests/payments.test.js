import { createHmac, randomUUID } from 'node:crypto';
import request from 'supertest';
import { app } from '../src/app.js';
import { config } from '../src/config.js';
import { pool } from '../src/db.js';
import { seatUpdates } from '../src/events/seatUpdates.js';
import { expireHolds } from '../src/holds/expiryJob.js';
import { resetDb } from './helpers/db.js';
import { createUser, eventInput } from './helpers/factories.js';

let organizer;
let ann;
let bob;
let event;
let hold; // Ann holds A1 and A2, 3000 in total
let announcements;
const record = (change) => announcements.push(change);

const send = (method, path, user, body) => {
  const req = request(app)[method](path);
  if (user) req.set('Authorization', user.auth);
  return req.send(body);
};
const holdSeats = async (user, from, to) =>
  (await send('post', `/events/${event.id}/holds`, user, {
    seatIds: event.seats.slice(from, to).map((s) => s.id),
  })).body;
const pay = (user, holdId = hold.holdId) => send('post', '/payments', user, { holdId });
const complete = (user, paymentId) =>
  send('post', `/mock-provider/payments/${paymentId}/complete`, user);
const makeOverdue = () => pool.query(`UPDATE holds SET expires_at = now() - interval '1 second'`);

// Computed here rather than with the app's own function, to check the contract.
const hmac = (raw, secret = config.webhookSecret) =>
  createHmac('sha256', secret).update(raw).digest('hex');
const deliver = (raw, signature = hmac(raw)) => {
  const req = request(app).post('/webhooks/payment').set('Content-Type', 'application/json');
  if (signature !== null) req.set('X-Signature', signature);
  return req.send(raw);
};
const webhookBody = (payment, overrides = {}) =>
  JSON.stringify({
    paymentId: payment.paymentId, holdId: payment.holdId, status: 'succeeded', amount: payment.amount, ...overrides,
  });

/** Everything a payment can change. */
async function snapshot() {
  const query = async (sql) => (await pool.query(sql)).rows;
  return {
    seats: await query('SELECT id, state, hold_id FROM seats ORDER BY id'),
    holds: await query('SELECT id, status FROM holds ORDER BY id'),
    payments: await query('SELECT id, status, refund_reason FROM payments ORDER BY id'),
    // Without the email columns, which change in the background (see email.test.js).
    bookings: await query(
      'SELECT id, user_id, event_id, hold_id, payment_id, reference, total FROM bookings ORDER BY id',
    ),
  };
}
async function expectRefund(paymentId, reason) {
  const { payments, bookings, seats } = await snapshot();
  expect(payments.find((p) => p.id === paymentId)).toMatchObject({
    status: 'refund_required', refund_reason: expect.stringMatching(reason),
  });
  expect(bookings).toEqual([]);
  expect(seats.some((s) => s.state === 'sold')).toBe(false);
}

beforeEach(async () => {
  await resetDb();
  organizer = await createUser('organizer');
  ann = await createUser('customer');
  bob = await createUser('customer');
  event = (await send('post', '/events', organizer, eventInput())).body;
  hold = await holdSeats(ann, 0, 2);
  announcements = [];
  seatUpdates.on('changed', record);
});
afterEach(() => seatUpdates.off('changed', record));
afterAll(() => pool.end());

describe('POST /payments', () => {
  test('creates a pending payment for the hold total', async () => {
    const res = await pay(ann);
    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      paymentId: expect.any(String), holdId: hold.holdId, amount: 3000, status: 'pending', refundReason: null,
    });
  });

  test('a repeated request returns the same pending payment', async () => {
    const results = await Promise.all([pay(ann), pay(ann), pay(ann)]);
    expect(new Set(results.map((r) => r.body.paymentId)).size).toBe(1);
    expect(results.map((r) => r.status).sort()).toEqual([200, 200, 201]);
  });

  test('checks the input and who is asking', async () => {
    expect((await send('post', '/payments', ann)).status).toBe(400);
    expect((await pay(ann, 'nope')).status).toBe(400);
    expect((await pay(ann, randomUUID())).status).toBe(404);
    expect((await pay(null)).status).toBe(401);
    expect((await pay(organizer)).status).toBe(403);
    expect((await pay(bob)).status).toBe(403);
  });

  test('returns 409 for a released hold and for a cancelled event', async () => {
    const other = await holdSeats(bob, 2, 3);
    await send('delete', `/holds/${hold.holdId}`, ann);
    expect((await pay(ann)).status).toBe(409);
    await send('post', `/events/${event.id}/cancel`, organizer);
    expect((await pay(bob, other.holdId)).status).toBe(409);
  });
});

describe('Required test 2: an expired hold frees its seats and cannot be paid for', () => {
  test.each([
    ['before the expiry job has run', false],
    ['after the expiry job has run', true],
  ])('%s', async (_, jobHasRun) => {
    const payment = (await pay(ann)).body;
    await makeOverdue();
    if (jobHasRun) {
      await expireHolds();
      const { seats } = await snapshot();
      expect(seats.every((s) => s.state === 'available')).toBe(true);
    }

    const res = await pay(ann);
    expect(res.status).toBe(409);
    expect(res.body.error).toMatch(/expired/);

    expect((await deliver(webhookBody(payment))).status).toBe(200);
    await expectRefund(payment.paymentId, /expired/);
  });
});

describe('POST /mock-provider/payments/:paymentId/complete', () => {
  test('pays through the webhook: seats sold, booking created, change announced', async () => {
    const { paymentId } = (await pay(ann)).body;
    const res = await complete(ann, paymentId);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ paymentId, status: 'succeeded' });
    const { seats, holds, bookings } = await snapshot();
    expect(seats.filter((s) => s.state === 'sold').map((s) => s.id).sort()).toEqual([...hold.seatIds].sort());
    expect(holds).toEqual([{ id: hold.holdId, status: 'consumed' }]);
    expect(bookings).toHaveLength(1);
    expect(bookings[0]).toMatchObject({
      user_id: ann.id, event_id: event.id, payment_id: paymentId, total: 3000,
      reference: expect.stringMatching(/^BK-[2-9A-Z]{10}$/),
    });
    expect(announcements).toEqual([
      { eventId: event.id, seatIds: [...hold.seatIds].sort(), state: 'sold' },
    ]);
  });

  test('creating a payment alone books nothing', async () => {
    await pay(ann);
    const { bookings, seats } = await snapshot();
    expect(bookings).toEqual([]);
    expect(seats.some((s) => s.state === 'sold')).toBe(false);
  });

  test('sold seats cannot be held, released, expired or paid for again', async () => {
    await complete(ann, (await pay(ann)).body.paymentId);
    const before = await snapshot();

    expect((await send('post', `/events/${event.id}/holds`, bob, { seatIds: hold.seatIds })).status).toBe(409);
    expect((await send('delete', `/holds/${hold.holdId}`, ann)).status).toBe(409);
    expect((await pay(ann)).status).toBe(409);
    await makeOverdue();
    await expireHolds();
    expect(await snapshot()).toEqual(before);
  });

  test('checks who is asking', async () => {
    const { paymentId } = (await pay(ann)).body;
    expect((await complete(null, paymentId)).status).toBe(401);
    expect((await complete(organizer, paymentId)).status).toBe(403);
    expect((await complete(bob, paymentId)).status).toBe(403);
    expect((await complete(ann, randomUUID())).status).toBe(404);
    expect((await complete(ann, 'nope')).status).toBe(404);
    expect((await snapshot()).bookings).toEqual([]);
  });
});

describe('POST /webhooks/payment', () => {
  let payment;
  beforeEach(async () => { payment = (await pay(ann)).body; });

  test('Required test 3: the same webhook twice creates exactly one booking', async () => {
    const raw = webhookBody(payment);
    expect((await deliver(raw)).status).toBe(200);
    const afterFirst = await snapshot();
    expect(afterFirst.bookings).toHaveLength(1);

    expect((await deliver(raw)).status).toBe(200);
    expect(await snapshot()).toEqual(afterFirst);
    expect(announcements).toHaveLength(1);
  });

  test('10 deliveries at the same moment create exactly one booking', async () => {
    const raw = webhookBody(payment);
    const results = await Promise.all(Array.from({ length: 10 }, () => deliver(raw)));
    expect(results.every((r) => r.status === 200)).toBe(true);
    expect((await snapshot()).bookings).toHaveLength(1);
    expect(announcements).toHaveLength(1);
  });

  test.each([
    ['missing', () => null],
    ['empty', () => ''],
    ['not hex', () => 'not-a-signature'],
    ['made with another secret', (raw) => hmac(raw, 'wrong-secret')],
    ['for another body', (raw) => hmac(`${raw} `)],
  ])('Required test 4: a signature that is %s returns 400 and changes nothing', async (_, makeSignature) => {
    const before = await snapshot();
    const raw = webhookBody(payment);
    const res = await deliver(raw, makeSignature(raw));
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: expect.any(String) });
    expect(await snapshot()).toEqual(before);
    expect(announcements).toEqual([]);
  });

  test('checks the signature against the raw bytes, not the parsed JSON', async () => {
    const raw = JSON.stringify(JSON.parse(webhookBody(payment)), null, 4);
    expect((await deliver(raw)).status).toBe(200);
    expect((await snapshot()).bookings).toHaveLength(1);
  });

  test.each([
    ['invalid JSON', () => '{', 400],
    ['another status', () => webhookBody(payment, { status: 'failed' }), 400],
    ['amount as text', () => webhookBody(payment, { amount: '3000' }), 400],
    ['another hold', () => webhookBody(payment, { holdId: randomUUID() }), 400],
    ['an unknown payment', () => webhookBody(payment, { paymentId: randomUUID() }), 404],
  ])('a signed body with %s is rejected and changes nothing', async (_, raw, status) => {
    const before = await snapshot();
    expect((await deliver(raw())).status).toBe(status);
    expect(await snapshot()).toEqual(before);
  });

  test('a wrong amount returns 400 and saves the reason, and the hold can still be paid properly', async () => {
    // The second round is a repeated delivery.
    for (let i = 0; i < 2; i += 1) {
      const res = await deliver(webhookBody(payment, { amount: 1 }));
      expect(res.status).toBe(400);
      expect(res.body).toEqual({ error: expect.stringMatching(/amount 1 /) });
      await expectRefund(payment.paymentId, /amount 1 /);
    }

    const retry = (await pay(ann)).body;
    expect(retry.paymentId).not.toBe(payment.paymentId);
    expect((await complete(ann, retry.paymentId)).body.status).toBe('succeeded');
  });

  test('a wrong amount after a successful payment changes nothing', async () => {
    await deliver(webhookBody(payment));
    const before = await snapshot();
    expect((await deliver(webhookBody(payment, { amount: 1 }))).status).toBe(400);
    expect(await snapshot()).toEqual(before);
  });

  test('a released hold is marked for refund, and the new holder keeps the seats', async () => {
    await send('delete', `/holds/${hold.holdId}`, ann);
    const bobsHold = await holdSeats(bob, 0, 2);
    expect((await deliver(webhookBody(payment))).status).toBe(200);
    await expectRefund(payment.paymentId, /released/);
    const { seats } = await snapshot();
    expect(seats.filter((s) => s.hold_id === bobsHold.holdId)).toHaveLength(2);
  });

  test('a cancelled event is marked for refund', async () => {
    await send('post', `/events/${event.id}/cancel`, organizer);
    expect((await deliver(webhookBody(payment))).status).toBe(200);
    await expectRefund(payment.paymentId, /cancelled/);
  });

  test('paying and releasing at the same moment has one consistent outcome', async () => {
    const [webhook, released] = await Promise.all([
      deliver(webhookBody(payment)),
      send('delete', `/holds/${hold.holdId}`, ann),
    ]);
    expect(webhook.status).toBe(200);
    const { bookings, seats, payments } = await snapshot();
    const sold = seats.filter((s) => s.state === 'sold').length;
    if (released.status === 200) {
      expect([bookings.length, sold, payments[0].status]).toEqual([0, 0, 'refund_required']);
    } else {
      expect(released.status).toBe(409);
      expect([bookings.length, sold, payments[0].status]).toEqual([1, 2, 'succeeded']);
    }
  });
});

describe('GET /bookings/me', () => {
  test('lists only my bookings, newest first', async () => {
    const second = await holdSeats(ann, 10, 11);
    const bobs = await holdSeats(bob, 2, 3);
    await complete(ann, (await pay(ann)).body.paymentId);
    await complete(ann, (await pay(ann, second.holdId)).body.paymentId);
    await complete(bob, (await pay(bob, bobs.holdId)).body.paymentId);

    const res = await send('get', '/bookings/me', ann);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ page: 1, limit: 20, total: 2 });
    expect(res.body.items.map((b) => b.total)).toEqual([900, 3000]);
    expect(res.body.items[1]).toEqual({
      id: expect.any(String),
      holdId: hold.holdId,
      reference: expect.stringMatching(/^BK-/),
      total: 3000,
      createdAt: expect.stringMatching(/Z$/),
      event: {
        id: event.id, name: 'Jazz Night', venue: 'Town Hall', city: 'Hyderabad', status: 'active',
        startsAt: '2099-01-31T18:00:00.000Z',
      },
      seats: [
        { id: event.seats[0].id, row: 'A', number: 1, price: 1500 },
        { id: event.seats[1].id, row: 'A', number: 2, price: 1500 },
      ],
    });

    const page2 = await send('get', '/bookings/me?limit=1&page=2', ann);
    expect(page2.body).toMatchObject({ page: 2, limit: 1, total: 2 });
    expect(page2.body.items[0].total).toBe(3000);
  });

  test('is empty at first, and for customers only', async () => {
    expect((await send('get', '/bookings/me', ann)).body.items).toEqual([]);
    expect((await send('get', '/bookings/me?page=0', ann)).status).toBe(400);
    expect((await send('get', '/bookings/me')).status).toBe(401);
    expect((await send('get', '/bookings/me', organizer)).status).toBe(403);
  });
});
