import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['integration-tests/standalone-sync-container.integration.ts'],
    hookTimeout: 900_000,
    testTimeout: 120_000,
  },
});
