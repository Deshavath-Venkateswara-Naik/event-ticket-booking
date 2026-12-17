// Sends again the confirmation emails that have not been delivered.
import { pool } from '../src/db.js';
import { retryUnsentEmails } from '../src/email/sendConfirmation.js';

try {
  const { sent, failed } = await retryUnsentEmails();
  console.log(`Sent ${sent} email(s), ${failed} failed.`);
} finally {
  await pool.end();
}
