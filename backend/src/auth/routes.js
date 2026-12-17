import bcrypt from 'bcrypt';
import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../db.js';
import { HttpError } from '../errors.js';
import { validate } from '../middleware/validate.js';
import { startLoginAttempt } from './loginLimit.js';
import { signToken } from './token.js';

const BCRYPT_ROUNDS = 10;
const UNIQUE_VIOLATION = '23505';

// Compared against when the account does not exist, so that the response time
// does not reveal which emails are registered.
const DUMMY_HASH = bcrypt.hashSync('no-such-account', BCRYPT_ROUNDS);

const email = z
  .string({ error: 'Email is required' })
  .trim()
  .toLowerCase()
  .max(254, 'Email is too long')
  .pipe(z.email({ error: 'Email is not valid' }));

const registerSchema = z.object(
  {
    email,
    password: z
      .string({ error: 'Password is required' })
      .min(8, 'Password must be at least 8 characters')
      // bcrypt silently ignores everything after 72 bytes.
      .refine((value) => Buffer.byteLength(value) <= 72, 'Password must be at most 72 bytes'),
    role: z.enum(['organizer', 'customer'], { error: 'Role must be organizer or customer' }),
  },
  { error: 'Request body must be a JSON object' },
);

const loginSchema = z.object(
  {
    email,
    password: z.string({ error: 'Password is required' }).min(1, 'Password is required'),
  },
  { error: 'Request body must be a JSON object' },
);

/** Lists the fields one by one, so the password hash can never slip through. */
function authResponse(user) {
  return {
    token: signToken(user),
    user: { id: user.id, email: user.email, role: user.role },
  };
}

export const authRouter = Router();

authRouter.post('/register', async (req, res) => {
  const { email, password, role } = validate(registerSchema, req.body);
  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
  try {
    const { rows: [user] } = await pool.query(
      `INSERT INTO users (email, password_hash, role) VALUES ($1, $2, $3)
       RETURNING id, email, role`,
      [email, passwordHash, role],
    );
    res.status(201).json(authResponse(user));
  } catch (err) {
    // The unique constraint decides, so two simultaneous requests cannot both win.
    if (err.code === UNIQUE_VIOLATION) {
      throw new HttpError(409, 'An account with this email already exists');
    }
    throw err;
  }
});

authRouter.post('/login', async (req, res) => {
  const { email, password } = validate(loginSchema, req.body);
  const attemptId = await startLoginAttempt(email);

  const { rows: [user] } = await pool.query(
    'SELECT id, email, role, password_hash FROM users WHERE email = $1',
    [email],
  );
  const passwordMatches = await bcrypt.compare(password, user?.password_hash ?? DUMMY_HASH);
  if (!user || !passwordMatches) {
    throw new HttpError(401, 'Email or password is incorrect');
  }

  await pool.query('DELETE FROM failed_logins WHERE id = $1', [attemptId]);
  res.json(authResponse(user));
});
