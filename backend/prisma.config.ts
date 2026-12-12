import dotenv from 'dotenv';
import { defineConfig } from 'prisma/config';

// Prisma 7 does not load .env by itself.
dotenv.config({ quiet: true });

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
  },
  datasource: {
    // CLI operations (migrations, introspection) use the Supabase session pooler,
    // never the transaction pooler used at runtime. Left optional so that
    // `prisma generate` and `prisma validate` work without database credentials (e.g. in CI).
    url: process.env.DIRECT_URL ?? '',
  },
});
