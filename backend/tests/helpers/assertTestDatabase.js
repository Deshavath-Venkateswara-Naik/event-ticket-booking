/**
 * Throws unless the database name contains "test". The tests wipe their database,
 * so this is the last guard against a wrong setting.
 */
export function assertTestDatabase(databaseUrl) {
  const name = new URL(databaseUrl).pathname.slice(1);
  if (!name.includes('test')) {
    throw new Error(`The tests wipe their database, and "${name}" does not have "test" in its name.`);
  }
}
