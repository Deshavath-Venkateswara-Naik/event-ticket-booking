// Set here and not left to Jest, which keeps a NODE_ENV that is already set. With
// NODE_ENV=development the tests would use, and wipe, the development database.
process.env.NODE_ENV = 'test';
// The tests expect the real hold time, whatever a local .env says.
process.env.HOLD_DURATION_SECONDS = '600';

export default {
  testEnvironment: 'node',
  testMatch: ['**/tests/**/*.test.js'],
  // Source files are native ES modules, so nothing needs transpiling.
  transform: {},
  globalSetup: './tests/helpers/globalSetup.js',
  setupFilesAfterEnv: ['./tests/helpers/setup.js'],
};
