import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    // The database integration suite is opt-in (`npm run test:db`, vitest.integration.config.ts).
    exclude: [...configDefaults.exclude, 'tests/integration/**'],
    env: {
      NODE_ENV: 'test',
      // Dummy value: tests never load .env and never reach a real database.
      DATABASE_URL: 'postgresql://test_user:test_password@localhost:5432/triply_test',
      // Dummy signing key for tests only.
      JWT_ACCESS_SECRET: 'test-only-jwt-secret-not-used-anywhere-else-0123456789',
      // Blank AI keys: a key set in the machine's environment must never reach a real model
      // from a unit test (blank means "not configured").
      ANTHROPIC_API_KEY: '',
      GEMINI_API_KEY: '',
    },
  },
});
