import {
  bigint,
  doublePrecision,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

/**
 * Every call to a flight data provider: what, why, how many result sets and
 * what it cost. The monthly budget and the per-minute rate limit are both
 * read from here, so they hold across pods (providers/usage/ledger.ts).
 * A row is written as pending, at its most it could cost, before the call
 * goes out, and settled when it comes back.
 */
export const providerCalls = pgTable(
  'provider_calls',
  {
    id: bigint({ mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
    /**
     * Whose call: live (the real provider, against the caps) or preview (the
     * fake, free, never counted against live's). src/data-source.ts.
     */
    dataSource: text().notNull(),
    provider: text().notNull(),
    /** The endpoint, as its price list names it: /flights/{ident}. */
    endpoint: text().notNull(),
    /** track (polling, the saved flights' share) or search, refresh, … */
    purpose: text().notNull(),
    /** The leg it was for, when there is one (no foreign key: kept when a leg goes). */
    legId: uuid(),
    /**
     * The API key whose GraphQL request made the call (a search, addFlight),
     * its id only; null for a poll, a job or a request with no key. No
     * foreign key: keys are revoked, not deleted.
     */
    apiKeyId: uuid(),
    /** pending, ok or error. */
    status: text().notNull(),
    httpStatus: integer(),
    /** Result sets: each page of up to 15 records is one. */
    pages: integer().notNull(),
    costUsd: doublePrecision().notNull(),
    error: text(),
    calledAt: timestamp({ withTimezone: true }).notNull(),
    finishedAt: timestamp({ withTimezone: true }),
  },
  (table) => [
    index().on(table.dataSource, table.provider, table.calledAt),
    // A flight's own calls (Flight.calls, the web UI's flight page).
    index().on(table.dataSource, table.legId),
  ],
);
