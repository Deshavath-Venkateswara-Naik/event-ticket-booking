import express from 'express';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { app } from '../src/app.js';
import { config } from '../src/config.js';
import { pool } from '../src/db.js';
import { authenticate, requireRole } from '../src/middleware/auth.js';
import { errorHandler } from '../src/middleware/errorHandler.js';
import { resetDb } from './helpers/db.js';

const PASSWORD = 'correct-horse';
const account = { email: 'ann@example.com', password: PASSWORD, role: 'customer' };

const register = (body) => request(app).post('/auth/register').send(body);
const login = (password, email = account.email) =>
  request(app).post('/auth/login').send({ email, password });

beforeEach(resetDb);
afterAll(() => pool.end());

describe('POST /auth/register', () => {
  test('creates a user, stores a bcrypt hash and returns a JWT', async () => {
    const res = await register(account);

    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      token: expect.any(String),
      user: { id: expect.any(String), email: account.email, role: 'customer' },
    });
    expect(jwt.verify(res.body.token, config.jwtSecret)).toMatchObject({
      sub: res.body.user.id,
      role: 'customer',
    });
    const { rows } = await pool.query('SELECT password_hash FROM users');
    expect(rows[0].password_hash).toMatch(/^\$2b\$10\$/);
  });

  test('returns 409 for an existing email, ignoring case', async () => {
    await register(account);
    const res = await register({ ...account, email: 'ANN@example.com' });
    expect(res.status).toBe(409);
    expect(res.body).toEqual({ error: expect.any(String) });
  });

  test('simultaneous registrations create one account', async () => {
    const results = await Promise.all(Array.from({ length: 5 }, () => register(account)));
    expect(results.map((r) => r.status).sort()).toEqual([201, 409, 409, 409, 409]);
  });

  test.each([
    ['no body', undefined],
    ['bad email', { ...account, email: 'nope' }],
    ['email of the wrong type', { ...account, email: 5 }],
    ['short password', { ...account, password: 'short' }],
    ['password over 72 bytes', { ...account, password: 'x'.repeat(73) }],
    ['unknown role', { ...account, role: 'admin' }],
    ['missing role', { email: account.email, password: PASSWORD }],
  ])('returns 400 for %s', async (_, body) => {
    const res = await register(body);
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: expect.any(String) });
  });
});

describe('POST /auth/login', () => {
  beforeEach(() => register(account));

  test('returns a JWT and no password data', async () => {
    const res = await login(PASSWORD);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      token: expect.any(String),
      user: { id: expect.any(String), email: account.email, role: 'customer' },
    });
  });

  test('gives the same answer for a wrong password and an unknown email', async () => {
    const wrongPassword = await login('wrong');
    const unknownEmail = await login('wrong', 'nobody@example.com');
    expect(wrongPassword.status).toBe(401);
    expect(unknownEmail.status).toBe(401);
    expect(unknownEmail.body).toEqual(wrongPassword.body);
  });

  test('returns 400 for invalid input', async () => {
    const res = await request(app).post('/auth/login').send({ email: account.email });
    expect(res.status).toBe(400);
  });

  test('after 5 failures returns 429, even for the right password, until the window passes', async () => {
    for (let i = 0; i < 5; i += 1) expect((await login('wrong')).status).toBe(401);

    const blocked = await login(PASSWORD);
    expect(blocked.status).toBe(429);
    expect(blocked.body).toEqual({ error: expect.any(String) });

    await pool.query(`UPDATE failed_logins SET attempted_at = now() - interval '14 minutes'`);
    expect((await login(PASSWORD)).status).toBe(429);

    await pool.query(`UPDATE failed_logins SET attempted_at = now() - interval '15 minutes'`);
    expect((await login(PASSWORD)).status).toBe(200);
  });

  test('limits each account separately', async () => {
    await register({ ...account, email: 'bob@example.com' });
    for (let i = 0; i < 5; i += 1) await login('wrong');
    expect((await login(PASSWORD, 'bob@example.com')).status).toBe(200);
  });

  test('successful logins do not count towards the limit', async () => {
    for (let i = 0; i < 6; i += 1) expect((await login(PASSWORD)).status).toBe(200);
  });

  test('parallel guesses cannot get past the limit', async () => {
    const results = await Promise.all(Array.from({ length: 20 }, () => login('wrong')));
    const statuses = results.map((r) => r.status);
    expect(statuses.filter((s) => s === 401)).toHaveLength(5);
    expect(statuses.filter((s) => s === 429)).toHaveLength(15);
  });
});

describe('auth middleware and role guard', () => {
  const guarded = express();
  guarded.get('/organizers', authenticate, requireRole('organizer'), (req, res) => res.json(req.user));
  guarded.use(errorHandler);

  const call = (authorization) => {
    const req = request(guarded).get('/organizers');
    return authorization ? req.set('Authorization', authorization) : req;
  };
  const sign = (payload, secret = config.jwtSecret, options = {}) =>
    jwt.sign(payload, secret, { subject: 'user-1', ...options });

  test('lets the right role through and sets req.user', async () => {
    const res = await call(`Bearer ${sign({ role: 'organizer' })}`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ id: 'user-1', role: 'organizer' });
  });

  test('returns 403 for the wrong role', async () => {
    const res = await call(`Bearer ${sign({ role: 'customer' })}`);
    expect(res.status).toBe(403);
    expect(res.body).toEqual({ error: expect.any(String) });
  });

  test.each([
    ['no header', undefined],
    ['another scheme', 'Basic abc'],
    ['a malformed token', 'Bearer nonsense'],
    ['a token signed with another secret', `Bearer ${sign({ role: 'organizer' }, 'other-secret')}`],
    ['an expired token', `Bearer ${sign({ role: 'organizer' }, undefined, { expiresIn: -1 })}`],
    ['an unsigned token', `Bearer ${sign({ role: 'organizer' }, '', { algorithm: 'none' })}`],
  ])('returns 401 for %s', async (_, header) => {
    const res = await call(header);
    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: expect.any(String) });
  });
});
