import { sql } from 'drizzle-orm';
import { check, index, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

/**
 * Pairing codes (PAIRING-CONTRACT.md): one row per code made, by the web
 * page or the app (`createPairing`), `cli pair`, or the first start's
 * bootstrap. A phone trades the code for its own API key (`POST /api/pair`),
 * once: the redeem sets redeemed_at in the statement that checks it. Only
 * the code's SHA-256 is kept. Unredeemed rows go 7 days after they expire;
 * redeemed ones stay, as the record of which key each phone got (and so the
 * first start knows a phone has paired: pairing/bootstrap.service.ts).
 */
export const pairingCodes = pgTable(
  'pairing_codes',
  {
    id: uuid().primaryKey().defaultRandom(),
    /** The normalised code's SHA-256, hex (pairing/code.ts). */
    codeHash: text().notNull().unique(),
    /** bootstrap (the first start's), cli or graphql. */
    kind: text().notNull(),
    /** What the person called the device it's for, if they did. */
    name: text(),
    /** The API key that asked for it; null for the CLI's and the bootstrap's. */
    createdByKeyId: uuid(),
    createdAt: timestamp({ withTimezone: true }).notNull(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    redeemedAt: timestamp({ withTimezone: true }),
    /** The key the redeem made. */
    redeemedKeyId: uuid(),
    /** What the phone said it is when it redeemed. */
    deviceName: text(),
  },
  (table) => [
    index().on(table.createdByKeyId),
    index().on(table.expiresAt),
    check('pairing_codes_kind', sql`${table.kind} in ('bootstrap', 'cli', 'graphql')`),
  ],
);
