import { defineConfig } from 'drizzle-kit';

// drizzle-kit: `npm run db:generate` (in backend/) diffs the tables against
// the migrations in drizzle/ and writes the next one. The app applies them
// itself when it starts (src/database/database.ts), so there's no separate
// migrate step to run before a deploy.
export default defineConfig({
  dialect: 'postgresql',
  // Each feature's tables, beside its code. A table file imports only
  // drizzle-orm (drizzle-kit loads each one on its own).
  schema: './src/**/*.table.ts',
  // DRIZZLE_OUT: test/migrations.spec.ts generates into a copy.
  out: process.env.DRIZZLE_OUT ?? './drizzle',
  // camelCase in TypeScript, snake_case in Postgres. database.ts says the same.
  casing: 'snake_case',
  strict: true,
});
