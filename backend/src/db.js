import pg from 'pg';
import { config } from './config.js';

export const pool = new pg.Pool({ connectionString: config.databaseUrl });

// Without a listener, an error on an idle connection would crash the process.
pool.on('error', (err) => console.error('Idle PostgreSQL client error', err));

/** Runs fn(client) in a transaction: commits on success, rolls back on error. */
export async function withTransaction(fn) {
  const client = await pool.connect();
  let broken;
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    // If the rollback fails too, discard the connection instead of reusing it.
    await client.query('ROLLBACK').catch((rollbackErr) => { broken = rollbackErr; });
    throw err;
  } finally {
    client.release(broken);
  }
}
