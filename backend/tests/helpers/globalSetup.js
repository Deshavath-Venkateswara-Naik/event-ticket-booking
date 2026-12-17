import 'dotenv/config';
import { runner } from 'node-pg-migrate';
import { assertTestDatabase } from './assertTestDatabase.js';

/** Brings the test database up to date, so `npm test` is the only command needed. */
export default async function globalSetup() {
  const databaseUrl = process.env.TEST_DATABASE_URL;
  if (!databaseUrl) throw new Error('TEST_DATABASE_URL is not set. See backend/.env.example.');
  assertTestDatabase(databaseUrl);
  await runner({
    databaseUrl,
    dir: 'migrations',
    direction: 'up',
    migrationsTable: 'pgmigrations',
    log: () => {},
  });
}
