import { index, jsonb, pgTable, primaryKey, text, timestamp } from 'drizzle-orm/pg-core';

// Each data source (src/data-source.ts: live, preview) keeps its own: a preview search
// never answers a live request, nor the other way.

/**
 * Search results, for a while: a list of normalized observations under its
 * query (number:UAL:60:2026-11-27), and each flight in it under its id
 * (flight:UAL60-KSFO-2026-11-27), so adding one costs nothing. Never legs:
 * a search result becomes a leg only when it's saved.
 */
export const searchCache = pgTable(
  'search_cache',
  {
    dataSource: text().notNull(),
    key: text().notNull(),
    value: jsonb().notNull(),
    fetchedAt: timestamp({ withTimezone: true }).notNull(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.dataSource, table.key] }), index().on(table.expiresAt)],
);
