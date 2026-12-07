import { date, pgTable, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core';

import { users } from '../users/users.table.js';

/**
 * The days a preview data source was seeded for a user
 * (flights/preview-seed.service.ts): once a day each, so a seeded flight the
 * user takes off stays off that day. Each user's saved flights are their own,
 * so each has a seed of their own.
 */
export const previewSeeds = pgTable(
  'preview_seeds',
  {
    userId: uuid()
      .notNull()
      .references(() => users.id),
    dataSource: text().notNull(),
    day: date({ mode: 'string' }).notNull(),
    seededAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.dataSource, table.day] })],
);
