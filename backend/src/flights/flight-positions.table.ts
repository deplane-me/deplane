import {
  doublePrecision,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

const instant = () => timestamp({ withTimezone: true });

/** The last position fetched for a provider's flight, kept ~2 minutes. */
export const flightPositions = pgTable(
  'flight_positions',
  {
    dataSource: text().notNull(),
    provider: text().notNull(),
    externalId: text().notNull(),
    at: instant().notNull(),
    latitude: doublePrecision().notNull(),
    longitude: doublePrecision().notNull(),
    altitudeFeet: integer(),
    groundSpeedMph: integer(),
    heading: doublePrecision(),
    fetchedAt: instant().notNull(),
  },
  (table) => [primaryKey({ columns: [table.dataSource, table.provider, table.externalId] })],
);
