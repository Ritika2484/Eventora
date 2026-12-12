import { defineConfig } from 'vitest/config';
import { getTestDatabaseUrl } from './test/database-url.js';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/integration/**/*.test.ts'],
    env: { DATABASE_URL: getTestDatabaseUrl() },
  },
});
