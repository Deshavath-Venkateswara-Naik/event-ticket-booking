import { config } from '../../src/config.js';
import { pool } from '../../src/db.js';
import { assertTestDatabase } from './assertTestDatabase.js';

export async function resetDb() {
  // Checks the database the app really uses, not just the one in the settings.
  assertTestDatabase(config.databaseUrl);
  await pool.query(
    'TRUNCATE users, failed_logins, events, seats, holds, payments, bookings',
  );
}
