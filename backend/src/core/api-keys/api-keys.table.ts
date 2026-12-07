import { index, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

// One row per key. The key itself is never stored: only its SHA-256, which
// is enough to recognise it and useless to anyone who reads the table. The
// key is random (256 bits), so a fast hash is safe here; a slow one (bcrypt,
// argon2) is for guessable secrets like passwords.
export const apiKeys = pgTable(
  'api_keys',
  {
    id: uuid().primaryKey().defaultRandom(),
    name: text().notNull(),
    // The key's first characters, to tell keys apart in a list.
    prefix: text().notNull(),
    hash: text().notNull().unique(),
    scopes: text().array().notNull().default([]),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp({ withTimezone: true }),
    lastUsedAt: timestamp({ withTimezone: true }),
    // Revoked keys are kept, so the list shows what a key was and when it
    // stopped working.
    revokedAt: timestamp({ withTimezone: true }),
  },
  (table) => [index().on(table.createdAt)],
);
