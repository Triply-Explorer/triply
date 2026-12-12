import { defineConfig } from 'prisma/config';
import {
  TEST_DATABASE_URL_VARIABLE,
  readLocalTestDatabaseUrl,
} from './tests/integration/localTestDatabase.js';

// Prisma config for the opt-in database integration suite ONLY.
//
// Unlike prisma.config.ts this file never loads .env and never reads DATABASE_URL or
// DIRECT_URL. It targets TRIPLY_TEST_DATABASE_URL, which must point to a disposable,
// local PostgreSQL database (loopback host, database name containing "test").
// Usage: docs/database-architecture.md §12.2.
const url = readLocalTestDatabaseUrl();
if (url === undefined) {
  throw new Error(
    `${TEST_DATABASE_URL_VARIABLE} is not set. This config only targets a disposable local test database.`,
  );
}

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
  },
  datasource: {
    url,
  },
});
