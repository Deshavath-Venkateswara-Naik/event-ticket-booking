import bcrypt from 'bcrypt';
import { pool, withTransaction } from '../src/db.js';
import { createEvent } from '../src/events/createEvent.js';

// Demo credentials, documented in the README.
const PASSWORD = 'Password123!';
const USERS = [
  { name: 'Olivia Organizer', email: 'organizer@example.com', role: 'organizer' },
  { name: 'Carl Customer', email: 'customer1@example.com', role: 'customer' },
  { name: 'Cathy Customer', email: 'customer2@example.com', role: 'customer' },
];

/** A date in the future, so seeded events are always bookable. */
function daysFromNow(days, hourUtc) {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + days);
  date.setUTCHours(hourUtc, 0, 0, 0);
  return date.toISOString();
}

const EVENTS = [
  {
    name: 'Monsoon Jazz Night',
    venue: 'Shilpakala Vedika',
    city: 'Hyderabad',
    startsAt: daysFromNow(14, 14),
    description: 'An evening of live jazz with local and touring bands.',
    seatLayout: [
      { row: 'A', seats: 10, price: 250000 },
      { row: 'B', seats: 10, price: 180000 },
      { row: 'C', seats: 12, price: 120000 },
      { row: 'D', seats: 12, price: 80000 },
    ],
  },
  {
    name: 'Stand-up Comedy Special',
    venue: 'Ranga Shankara',
    city: 'Bengaluru',
    startsAt: daysFromNow(21, 13),
    description: 'Five comedians, one stage and two hours of new material.',
    seatLayout: [
      { row: 'A', seats: 8, price: 99900 },
      { row: 'B', seats: 8, price: 79900 },
      { row: 'C', seats: 8, price: 49900 },
    ],
  },
  {
    name: 'Indie Rock Festival',
    venue: 'Gachibowli Stadium',
    city: 'Hyderabad',
    startsAt: daysFromNow(45, 11),
    description: 'A full day of live indie and rock music, with food stalls.',
    seatLayout: [
      { row: 'A', seats: 15, price: 350000 },
      { row: 'B', seats: 15, price: 200000 },
    ],
  },
];

async function seed(client) {
  const { rowCount } = await client.query(
    'SELECT 1 FROM users WHERE email = ANY($1)',
    [USERS.map((u) => u.email)],
  );
  if (rowCount > 0) {
    console.log('Seed users already exist, nothing to do.');
    return;
  }

  const passwordHash = await bcrypt.hash(PASSWORD, 10);
  let organizerId;
  for (const user of USERS) {
    const { rows } = await client.query(
      'INSERT INTO users (name, email, password_hash, role) VALUES ($1, $2, $3, $4) RETURNING id',
      [user.name, user.email, passwordHash, user.role],
    );
    if (user.role === 'organizer') organizerId = rows[0].id;
  }
  for (const event of EVENTS) {
    await createEvent(client, organizerId, event);
  }
  console.log(`Seeded ${USERS.length} users and ${EVENTS.length} events.`);
}

try {
  await withTransaction(seed);
} finally {
  await pool.end();
}
