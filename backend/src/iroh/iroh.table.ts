import { sql } from 'drizzle-orm';
import { check, pgTable, smallint, text, timestamp } from 'drizzle-orm/pg-core';

/**
 * The backend's Iroh identity (IROH-CONTRACT.md, "Identity and pairing"): one
 * row, made the first time something asks for it (identity.service.ts). Its
 * secret key is what the endpoint id, and so the pairing ticket, come from:
 * kept here, the ticket stays the same across restarts, moves and new pods,
 * with nothing for a self-hoster to configure. It's a private key: never
 * logged, never served.
 */
export const irohIdentity = pgTable(
  'iroh_identity',
  {
    /** Always 1: there is one identity. */
    id: smallint().primaryKey().default(1),
    /** The Ed25519 secret key's 32 bytes, as hex. */
    secretKey: text().notNull(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [check('iroh_identity_one_row', sql`${table.id} = 1`)],
);
