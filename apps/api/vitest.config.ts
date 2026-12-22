import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts'],
    testTimeout: 60_000,
    hookTimeout: 60_000,
    // Integration tests share one database; keep them sequential.
    fileParallelism: false,
    env: { NODE_ENV: 'test' },
  },
});
