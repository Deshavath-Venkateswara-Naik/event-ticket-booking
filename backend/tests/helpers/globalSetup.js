import 'dotenv/config';
import { runner } from 'node-pg-migrate';

/** Brings the test database up to date, so `npm test` is the only command needed. */
export default async function globalSetup() {
  const databaseUrl = process.env.TEST_DATABASE_URL;
  if (!databaseUrl || databaseUrl === process.env.DATABASE_URL) {
    throw new Error('TEST_DATABASE_URL must be set and differ from DATABASE_URL: tests wipe it.');
  }
  await runner({
    databaseUrl,
    dir: 'migrations',
    direction: 'up',
    migrationsTable: 'pgmigrations',
    log: () => {},
  });
}
