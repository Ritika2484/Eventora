import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    exclude: [
      ...configDefaults.exclude,
      'test/integration/**',
      'test/e2e/**',
      'frontend/**',
    ],
  },
});
