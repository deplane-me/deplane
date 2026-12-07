import { pgTable, text, timestamp } from 'drizzle-orm/pg-core';

/**
 * A Preview Server's sandboxes (`preview:<device>`, preview/sandbox.ts), by
 * when each was last used (preview/seen.ts writes it at most once a minute):
 * what the idle sandboxes' cleanup (preview/cleanup.service.ts) reads, kept
 * across restarts. Its data source is the sandbox.
 */
export const previewSandboxes = pgTable('preview_sandboxes', {
  dataSource: text().primaryKey(),
  firstSeenAt: timestamp({ withTimezone: true }).notNull(),
  lastSeenAt: timestamp({ withTimezone: true }).notNull(),
});
