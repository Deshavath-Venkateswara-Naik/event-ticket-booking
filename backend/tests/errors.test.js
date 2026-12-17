import { jest } from '@jest/globals';
import request from 'supertest';
import { app } from '../src/app.js';
import { pool } from '../src/db.js';

afterEach(() => jest.restoreAllMocks());
afterAll(() => pool.end());

const post = (path, body, headers = {}) =>
  request(app).post(path).set({ 'Content-Type': 'application/json', ...headers }).send(body);
const tooLarge = JSON.stringify({ email: 'x'.repeat(200_000) });

test.each([
  ['invalid JSON', () => post('/auth/login', '{bad'), 400],
  ['a body that is too large', () => post('/auth/login', tooLarge), 400],
  ['a webhook body that is too large', () => post('/webhooks/payment', tooLarge), 400],
  ['an unknown charset', () => post('/auth/login', '{}', { 'Content-Type': 'application/json; charset=foo' }), 400],
  ['an unknown encoding', () => post('/auth/login', '{}', { 'Content-Encoding': 'foo' }), 400],
  ['a malformed URL', () => request(app).get('/events/%E0%A4%A'), 400],
  ['an unknown route', () => request(app).get('/nope'), 404],
])('%s gets the shared error format', async (_, send, status) => {
  const res = await send();
  expect(res.status).toBe(status);
  expect(res.body).toEqual({ error: expect.any(String) });
});

test('an unexpected failure returns 500 without its details', async () => {
  jest.spyOn(pool, 'query').mockRejectedValue(new Error('secret database detail'));
  const log = jest.spyOn(console, 'error').mockImplementation(() => {});
  const res = await request(app).get('/events');
  expect(res.status).toBe(500);
  expect(res.body.error).not.toContain('secret');
  expect(log).toHaveBeenCalled();
});
