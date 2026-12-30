import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

// The people a server has (docs/DESIGN.md, "Users"): its owner, who set it up
// and manages it, and the members the owner invited, each with flights of
// their own. Every API key is one user's (api_key_users); a key with no row
// there is the owner's (keys from the CLI, scripts, the Mac app, and every
// key from before users), as is a request with no key (OPEN_ACCESS).

/**
 * The users. Exactly one owner, made by the migration that added users
 * (0019_users.sql), which gave it every key and saved flight there was. A
 * removed member is disabled, not deleted: its keys are revoked, its devices
 * and saved flights gone, and the row stays as the record of who it was.
 */
export const users = pgTable(
  'users',
  {
    id: uuid().primaryKey().defaultRandom(),
    /** What the owner calls them (an invite's name), or "Owner". */
    name: text().notNull(),
    /** owner (one) or member. */
    role: text().notNull(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    /** When the owner removed them; their keys stop working then. */
    disabledAt: timestamp({ withTimezone: true }),
    /**
     * A member who started a trial themselves (POST /api/trial, src/trial/):
     * a few real flights for good, and a stricter allowlist. A marker, not a
     * role: whatever reads the role treats them as the member they are.
     */
    trial: boolean().notNull().default(false),
  },
  (table) => [
    check('users_role', sql`${table.role} in ('owner', 'member')`),
    check('users_trial_is_member', sql`not ${table.trial} or ${table.role} = 'member'`),
    // The new trials of the last day are counted before each one (trial/).
    index('users_trials')
      .on(table.createdAt)
      .where(sql`${table.trial}`),
    // One owner.
    uniqueIndex('users_one_owner')
      .on(table.role)
      .where(sql`${table.role} = 'owner'`),
  ],
);

/**
 * Whose each API key is (the api_keys table is core/api-keys', so the
 * user goes beside it rather than in it). A member's key gets its row in the
 * same transaction as the key itself (users/user-keys.ts); a key with no row
 * is the owner's.
 */
export const apiKeyUsers = pgTable(
  'api_key_users',
  {
    // api_keys.id, with no foreign key: core/api-keys' table stays as it
    // and its tools have it (a key is revoked, never deleted, by either).
    apiKeyId: uuid().primaryKey(),
    userId: uuid()
      .notNull()
      .references(() => users.id),
  },
  (table) => [index().on(table.userId)],
);
