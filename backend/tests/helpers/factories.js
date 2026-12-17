import { signToken } from '../../src/auth/token.js';
import { pool } from '../../src/db.js';

let counter = 0;

/** Inserts a user directly and returns { id, role, auth }, auth being the header value. */
export async function createUser(role) {
  counter += 1;
  const { rows: [user] } = await pool.query(
    `INSERT INTO users (email, password_hash, role) VALUES ($1, 'not-a-real-hash', $2)
     RETURNING id, role`,
    [`user${counter}@example.com`, role],
  );
  return { ...user, auth: `Bearer ${signToken(user)}` };
}

export function eventInput(overrides = {}) {
  return {
    name: 'Jazz Night',
    venue: 'Town Hall',
    city: 'Hyderabad',
    startsAt: '2099-01-31T18:00:00.000Z',
    description: 'Live jazz.',
    layout: [
      { row: 'A', seats: 10, price: 1500 },
      { row: 'B', seats: 5, price: 900 },
    ],
    ...overrides,
  };
}
