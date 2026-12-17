import { createHmac } from 'node:crypto';
import { jest } from '@jest/globals';
import request from 'supertest';
import { app } from '../src/app.js';
import { config } from '../src/config.js';
import { pool } from '../src/db.js';
import { emailsSettled, retryUnsentEmails, startConfirmationEmail } from '../src/email/sendConfirmation.js';
import { setTransport } from '../src/email/transport.js';
import { resetDb } from './helpers/db.js';
import { createUser, eventInput } from './helpers/factories.js';

let organizer;
let ann;
let payment;
let messages;

const post = (path, user, body) => request(app).post(path).set('Authorization', user.auth).send(body);
const workingTransport = { sendMail: async (message) => { messages.push(message); } };
const brokenTransport = { sendMail: async () => { throw new Error('mail server is down'); } };

const deliverWebhook = () => {
  const raw = JSON.stringify({ ...payment, status: 'succeeded' });
  return request(app)
    .post('/webhooks/payment')
    .set('Content-Type', 'application/json')
    .set('X-Signature', createHmac('sha256', config.webhookSecret).update(raw).digest('hex'))
    .send(raw);
};
const bookings = async () => (await pool.query(
  `SELECT id, reference, email_status, email_error, email_attempts, email_last_attempt_at FROM bookings`,
)).rows;

async function pendingPayment(eventOverrides) {
  const event = (await post('/events', organizer, eventInput(eventOverrides))).body;
  const seatIds = [event.seats[0].id, event.seats[10].id];
  const { holdId } = (await post(`/events/${event.id}/holds`, ann, { seatIds })).body;
  const { paymentId, amount } = (await post('/payments', ann, { holdId })).body;
  return { paymentId, holdId, amount };
}

beforeEach(async () => {
  await resetDb();
  messages = [];
  setTransport(workingTransport);
  organizer = await createUser('organizer');
  ann = await createUser('customer');
  payment = await pendingPayment();
});
afterEach(() => jest.restoreAllMocks());
afterAll(() => pool.end());

test('a confirmed booking sends one email with the event, seats, total and reference', async () => {
  expect((await deliverWebhook()).status).toBe(200);
  await emailsSettled();

  const [booking] = await bookings();
  const { rows: [{ email }] } = await pool.query('SELECT email FROM users WHERE id = $1', [ann.id]);
  expect(messages).toHaveLength(1);
  expect(messages[0].to).toBe(email);
  expect(messages[0].subject).toContain(booking.reference);
  for (const body of [messages[0].text, messages[0].html]) {
    expect(body).toContain('Jazz Night');
    expect(body).toContain('Town Hall, Hyderabad');
    expect(body).toContain('31 January 2099');
    expect(body).toMatch(/A1 \(₹15\.00\), B1 \(₹9\.00\)/);
    expect(body).toContain('₹24.00');
    expect(body).toContain(booking.reference);
  }
  expect(booking).toMatchObject({
    email_status: 'sent', email_error: null, email_attempts: 1, email_last_attempt_at: expect.any(Date),
  });
});

test('repeated and simultaneous webhooks send one email', async () => {
  await Promise.all(Array.from({ length: 5 }, deliverWebhook));
  await emailsSettled();
  await deliverWebhook();
  await emailsSettled();
  expect(messages).toHaveLength(1);
});

test('simultaneous sends of the same booking send one email', async () => {
  await deliverWebhook();
  await emailsSettled();
  messages = [];
  await pool.query(`UPDATE bookings SET email_status = 'pending'`);

  const [{ id }] = await bookings();
  for (let i = 0; i < 10; i += 1) startConfirmationEmail(id);
  await emailsSettled();
  expect(messages).toHaveLength(1);
});

test('a failed email keeps the booking and the 200, and records the failure', async () => {
  setTransport(brokenTransport);
  const log = jest.spyOn(console, 'error').mockImplementation(() => {});

  const res = await deliverWebhook();
  await emailsSettled();

  expect(res.status).toBe(200);
  expect(res.body).toEqual({ received: true, paymentStatus: 'succeeded' });
  expect(await bookings()).toEqual([expect.objectContaining({
    email_status: 'failed', email_error: 'mail server is down', email_attempts: 1, email_last_attempt_at: expect.any(Date),
  })]);
  const { rows } = await pool.query(`SELECT count(*)::int AS n FROM seats WHERE state = 'sold'`);
  expect(rows[0].n).toBe(2);
  expect(log).toHaveBeenCalledTimes(1);
});

test('the webhook responds without waiting for the mail server', async () => {
  let finishSending;
  setTransport({ sendMail: () => new Promise((resolve) => { finishSending = resolve; }) });

  expect((await deliverWebhook()).status).toBe(200);
  expect((await bookings())[0].email_status).not.toBe('sent');

  while (!finishSending) await new Promise((resolve) => { setTimeout(resolve, 5); });
  expect((await bookings())[0].email_status).toBe('sending');
  finishSending();
  await emailsSettled();
  expect((await bookings())[0].email_status).toBe('sent');
});

test('text from the organizer is escaped in the HTML', async () => {
  payment = await pendingPayment({ name: '<b>Rock & "Roll"</b>' });
  await deliverWebhook();
  await emailsSettled();
  expect(messages[0].html).not.toContain('<b>');
  expect(messages[0].html).toContain('&#60;b&#62;Rock &#38; &#34;Roll&#34;&#60;/b&#62;');
});

describe('retrying', () => {
  test('sends a failed email again, once', async () => {
    setTransport(brokenTransport);
    jest.spyOn(console, 'error').mockImplementation(() => {});
    await deliverWebhook();
    await emailsSettled();
    expect(await retryUnsentEmails()).toEqual({ sent: 0, failed: 1 });

    setTransport(workingTransport);
    const results = await Promise.all([retryUnsentEmails(), retryUnsentEmails()]);
    expect(results.reduce((n, r) => n + r.sent, 0)).toBe(1);
    expect(messages).toHaveLength(1);
    expect((await bookings())[0]).toMatchObject({ email_status: 'sent', email_error: null, email_attempts: 3 });
    expect(await retryUnsentEmails()).toEqual({ sent: 0, failed: 0 });
  });

  test('leaves an email that is being sent alone, unless it was cut off long ago', async () => {
    await deliverWebhook();
    await emailsSettled();
    await pool.query(`UPDATE bookings SET email_status = 'sending', email_last_attempt_at = now() - interval '9 minutes'`);
    expect(await retryUnsentEmails()).toEqual({ sent: 0, failed: 0 });
    await pool.query(`UPDATE bookings SET email_last_attempt_at = now() - interval '11 minutes'`);
    expect(await retryUnsentEmails()).toEqual({ sent: 1, failed: 0 });
  });
});
