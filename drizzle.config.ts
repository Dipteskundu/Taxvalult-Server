import 'dotenv/config';
import { defineConfig } from 'drizzle-kit';

/**
 * Drizzle Kit configuration. Migrations are generated as versioned SQL files
 * into /drizzle and applied with `npm run db:migrate` (DEP-09).
 */
export default defineConfig({
  schema: './src/db/schema.ts',
  out: './drizzle',
  dialect: 'postgresql',
  dbCredentials: {
    url: process.env.DATABASE_URL ?? 'postgres://postgres@localhost:5432/taxvault',
  },
  strict: true,
  verbose: true,
});
