import { defineConfig } from 'vitest/config';

// Opt-in database integration suite (`npm run test:db`). Never part of `npm test`.
// Requires TRIPLY_TEST_DATABASE_URL pointing to a disposable local PostgreSQL database;
// see tests/integration/localTestDatabase.ts and docs/database-architecture.md §12.2.
// DATABASE_URL and DIRECT_URL are deliberately not set here, and .env is never loaded.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/integration/**/*.db.test.ts'],
    env: {
      NODE_ENV: 'test',
      // Dummy signing key for tests only; rate limits raised so the suite's many logins pass.
      JWT_ACCESS_SECRET: 'test-only-jwt-secret-not-used-anywhere-else-0123456789',
      AUTH_RATE_LIMIT_MAX: '1000',
      INVITE_RATE_LIMIT_MAX: '1000',
      // Blank AI keys: the suite fakes the model and must never reach a real one.
      ANTHROPIC_API_KEY: '',
      GEMINI_API_KEY: '',
    },
    // One shared database: run test files one after another.
    fileParallelism: false,
    testTimeout: 15_000,
    hookTimeout: 30_000,
  },
});
