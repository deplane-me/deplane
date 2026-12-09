import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

import { users } from '../users/users.table.js';

// Invites (docs/DESIGN.md, "Users"): a code the owner gives a friend, which
// their phone trades for a member account of its own and a key (POST
// /api/pair, beside pairing codes). Stored as the code's SHA-256 only, as
// pairing codes are, and redeemed at most `max_uses` times before it
// expires or is revoked. A flight share (kind `share`) is an invite with a
// flight: redeemed by a new phone it also follows the flight, and a user who
// already has a key follows it with the code (followSharedFlight).
// Not flight data: no `data_source` column (the gate's), so a share names its
// flight's data source as `share_source`.

const instant = () => timestamp({ withTimezone: true });

export const invites = pgTable(
  'invites',
  {
    id: uuid().primaryKey().defaultRandom(),
    /** The normalised code's SHA-256, hex (pairing/code.ts's hashCode). */
    codeHash: text().notNull().unique(),
    /**
     * invite (the owner's, for one friend), share (a flight, for a group), or
     * device (a member pairing another device of their own: no new user).
     */
    kind: text().notNull(),
    /** Who it's for, as the owner called them: the new member's name. */
    name: text(),
    createdBy: uuid()
      .notNull()
      .references(() => users.id),
    createdAt: instant().notNull(),
    expiresAt: instant().notNull(),
    revokedAt: instant(),
    /** How many new members it may make: 1 for an invite, the owner's setting for a share. */
    maxUses: integer().notNull(),
    uses: integer().notNull().default(0),
    /** A share's flight: its data source, leg and id. */
    shareSource: text(),
    shareLegId: uuid(),
    shareFlightId: text(),
  },
  (table) => [
    index().on(table.createdBy),
    check('invites_kind', sql`${table.kind} in ('invite', 'share', 'device')`),
  ],
);

/**
 * The flights an owner's invite shares too (createInvite's `flightIds`):
 * whoever redeems it follows each, as a share's follower does, kept apart
 * from their own flights. Not flight data either (no `data_source`): each
 * names its flight's data source as `share_source`, as an invite does.
 */
export const inviteFlights = pgTable(
  'invite_flights',
  {
    inviteId: uuid()
      .notNull()
      .references(() => invites.id, { onDelete: 'cascade' }),
    shareSource: text().notNull(),
    shareLegId: uuid().notNull(),
    shareFlightId: text().notNull(),
    /** Its place in the invite: the order the owner picked them in. */
    position: integer().notNull(),
  },
  (table) => [primaryKey({ columns: [table.inviteId, table.shareLegId] })],
);

/** Who redeemed an invite, and when: the owner's People page shows them. */
export const inviteRedemptions = pgTable(
  'invite_redemptions',
  {
    id: uuid().primaryKey().defaultRandom(),
    inviteId: uuid()
      .notNull()
      .references(() => invites.id, { onDelete: 'cascade' }),
    userId: uuid()
      .notNull()
      .references(() => users.id),
    redeemedAt: instant().notNull(),
    /** True when the redeem made the user (a new phone); false for a user who followed a share with their key. */
    newUser: boolean().notNull(),
  },
  (table) => [index().on(table.inviteId)],
);
