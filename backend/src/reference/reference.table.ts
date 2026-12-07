import { doublePrecision, index, pgTable, text, timestamp } from 'drizzle-orm/pg-core';

// Reference data: what a flight points at by code. Seeded in bulk when the
// app starts (reference/seed.ts, from data/), and filled lazily, with
// INSERT … ON CONFLICT DO NOTHING, when the provider names one the seed
// doesn't have.

/** Airports, keyed by ICAO. IATA and the FAA's LID are aliases. */
export const airports = pgTable(
  'airports',
  {
    icao: text().primaryKey(),
    iata: text(),
    lid: text(),
    name: text().notNull(),
    city: text(),
    countryCode: text(),
    /** Null only for an `expired` airport (below). */
    latitude: doublePrecision(),
    longitude: doublePrecision(),
    /** IANA zone: America/Los_Angeles. */
    timeZone: text().notNull(),
    /**
     * ourairports (the seed), the provider that filled it in (aeroapi,
     * fake), or `expired`: one filled in from FlightAware that the retention
     * job reduced to its codes and a time zone of its own
     * (retention/reference.ts, docs/flightaware-data.md).
     */
    source: text().notNull(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index().on(table.iata)],
);

/** Airlines, keyed by ICAO. IATA codes are not unique across airlines. */
export const airlines = pgTable(
  'airlines',
  {
    icao: text().primaryKey(),
    iata: text(),
    name: text().notNull(),
    country: text(),
    // No longer filled or served (an airline is its codes, name and
    // country): left as nullable columns, emptied by 0021, so a server still
    // running the old code during a deploy reads and writes them unharmed.
    callsign: text(),
    alliance: text(),
    phone: text(),
    website: text(),
    /**
     * bundled (the seed), observation (a code a flight named, and nothing
     * more), the provider that filled it in (aeroapi, fake), or `expired`:
     * one filled in from FlightAware that the retention job reduced to its
     * codes (retention/reference.ts).
     */
    source: text().notNull(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index().on(table.iata)],
);
