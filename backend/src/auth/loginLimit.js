import { withTransaction } from '../db.js';
import { HttpError } from '../errors.js';

const MAX_FAILURES = 5;
const WINDOW_SECONDS = 15 * 60;

/**
 * Throws a 429 if the account has 5 failures in the last 15 minutes. Otherwise
 * it records this attempt as a failure and returns its id.
 *
 * The attempt is recorded before the password is checked, and removed again if
 * the password is correct. Checking first and recording later would let many
 * parallel guesses pass before any of them was counted.
 */
export async function startLoginAttempt(email) {
  return withTransaction(async (client) => {
    // Attempts on the same account take turns, so each one sees the others.
    await client.query(`SELECT pg_advisory_xact_lock(hashtextextended('login:' || $1, 0))`, [email]);
    await client.query(
      `DELETE FROM failed_logins
       WHERE email = $1 AND attempted_at <= now() - make_interval(secs => $2)`,
      [email, WINDOW_SECONDS],
    );
    const { rows: [{ failures }] } = await client.query(
      'SELECT count(*)::int AS failures FROM failed_logins WHERE email = $1',
      [email],
    );
    if (failures >= MAX_FAILURES) {
      throw new HttpError(429, 'Too many failed logins. Please try again in up to 15 minutes.');
    }
    const { rows: [attempt] } = await client.query(
      'INSERT INTO failed_logins (email) VALUES ($1) RETURNING id',
      [email],
    );
    return attempt.id;
  });
}
