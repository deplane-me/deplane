import { pgTable, timestamp } from 'drizzle-orm/pg-core';

/**
 * The server's own uptime (uptime.ts): each run of minutes it was up, one
 * heartbeat a minute extending the latest run's `last_beat`. A new row only
 * when the server comes back after a minute or more with no heartbeat, so
 * the gaps between rows are its downtimes. The server's own record, not
 * FlightAware's data; kept UPTIME_RETENTION_DAYS (40) after a run ends.
 */
export const uptimeRuns = pgTable('uptime_runs', {
  /** The run's first minute. Two processes starting one together insert one. */
  startedAt: timestamp({ withTimezone: true }).primaryKey(),
  /** Its latest minute with a heartbeat (that minute's start). */
  lastBeat: timestamp({ withTimezone: true }).notNull(),
});
