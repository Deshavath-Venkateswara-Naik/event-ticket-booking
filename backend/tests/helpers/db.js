import { pool } from '../../src/db.js';

export async function resetDb() {
  await pool.query(
    'TRUNCATE users, failed_logins, events, seats, holds, payments, bookings',
  );
}
