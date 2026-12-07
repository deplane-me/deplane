import { sql } from 'drizzle-orm';
import { check, pgTable, smallint, timestamp, uuid } from 'drizzle-orm/pg-core';

/**
 * This server's identity (SERVERS-CONTRACT.md, `serverInfo.id`): one row,
 * made the first time something asks for it (server-info.service.ts). The app
 * keeps its saved servers by this id, so it stays the same across restarts,
 * image upgrades and a new Iroh key: it belongs to the database, not to the
 * environment.
 */
export const serverIdentity = pgTable(
  'server_identity',
  {
    /** Always 1: there is one server. */
    id: smallint().primaryKey().default(1),
    /** What serverInfo.id answers. */
    serverId: uuid().notNull(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [check('server_identity_one_row', sql`${table.id} = 1`)],
);
