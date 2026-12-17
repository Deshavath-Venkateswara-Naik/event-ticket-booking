export default {
  testEnvironment: 'node',
  testMatch: ['**/tests/**/*.test.js'],
  // Source files are native ES modules, so nothing needs transpiling.
  transform: {},
  globalSetup: './tests/helpers/globalSetup.js',
  setupFilesAfterEnv: ['./tests/helpers/setup.js'],
};
