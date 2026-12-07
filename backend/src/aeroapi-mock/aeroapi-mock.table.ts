import {
  bigint,
  boolean,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgSchema,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

import type { Announcement, AnnouncementKind, Flight } from './model.js';

// The AeroAPI mock's own data (README.md beside this), in a Postgres schema of
// its own, apart from the app's: its flights and their plans, the
// announcements, what it served and the transitions between answers, its
// request log, airports' delays and faults to inject. Nothing outside
// src/aeroapi-mock/ reads these; dropping the schema drops the mock's data.
// (What the backend itself stores of the mock data source's flights is in the
// app's tables, as data source `mock`, like the preview's.)
export const aeroapiMock = pgSchema('aeroapi_mock');

/** A flight: its schedule, aircraft and plan (model.ts's Flight, whole, in `data`). */
export const mockFlights = aeroapiMock.table(
  'flights',
  {
    faFlightId: text().primaryKey(),
    /** The operator's ICAO designator: UAL500. */
    ident: text().notNull(),
    /** Marketing designators (ICAO) it's also sold as. */
    codeshares: text().array().notNull(),
    origin: text().notNull(),
    registration: text().notNull(),
    scheduledOut: timestamp({ withTimezone: true }).notNull(),
    /** timetable (made from catalog.ts) or admin (POST /api/aeroapi-mock/flights). */
    source: text().notNull(),
    data: jsonb().$type<Flight>().notNull(),
  },
  (table) => [
    index().on(table.ident, table.scheduledOut),
    index().on(table.origin, table.scheduledOut),
    index().on(table.registration, table.scheduledOut),
  ],
);

/** What the data source hears about a flight, and when: a delay, a gate change, a cancellation, a diversion. */
export const mockAnnouncements = aeroapiMock.table(
  'announcements',
  {
    id: bigint({ mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
    faFlightId: text()
      .notNull()
      .references(() => mockFlights.faFlightId, { onDelete: 'cascade' }),
    at: timestamp({ withTimezone: true }).notNull(),
    kind: text().$type<AnnouncementKind>().notNull(),
    /** The rest of the announcement (model.ts): minutes, gate, to, source. */
    data: jsonb().$type<Omit<Announcement, 'at' | 'kind'>>().notNull(),
  },
  (table) => [index().on(table.faFlightId, table.at)],
);

/** The local dates the timetable's flights have been made for. */
export const mockGeneratedDates = aeroapiMock.table('generated_dates', {
  localDate: text().primaryKey(),
});

/** Every record answered, at the caller's `now`. */
export const mockServed = aeroapiMock.table(
  'served',
  {
    id: bigint({ mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
    faFlightId: text().notNull(),
    /** flight, or a diversion's two: diversion and original. */
    record: text().notNull(),
    now: timestamp({ withTimezone: true }).notNull(),
    servedAt: timestamp({ withTimezone: true }).notNull(),
    status: text().notNull(),
    body: jsonb().notNull(),
  },
  (table) => [index().on(table.faFlightId, table.id)],
);

/** A status change between two answers about a flight, checked against the allowed graph. */
export const mockTransitions = aeroapiMock.table(
  'transitions',
  {
    id: bigint({ mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
    faFlightId: text().notNull(),
    record: text().notNull(),
    now: timestamp({ withTimezone: true }).notNull(),
    previousNow: timestamp({ withTimezone: true }).notNull(),
    fromStatus: text().notNull(),
    toStatus: text().notNull(),
    /** The caller's clock went back: not checked. */
    rewound: boolean().notNull(),
    allowed: boolean().notNull(),
  },
  (table) => [index().on(table.faFlightId, table.id)],
);

/** Every AeroAPI call the mock answered. */
export const mockRequests = aeroapiMock.table('requests', {
  id: bigint({ mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
  at: timestamp({ withTimezone: true }).notNull(),
  now: timestamp({ withTimezone: true }).notNull(),
  path: text().notNull(),
  query: jsonb().$type<Record<string, string>>().notNull(),
  status: integer().notNull(),
  resultSets: integer().notNull(),
  faFlightIds: text().array().notNull(),
});

/** An airport's delays, between two instants (either open). */
export const mockAirportDelays = aeroapiMock.table('airport_delays', {
  id: bigint({ mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
  airport: text().notNull(),
  color: text().$type<'green' | 'yellow' | 'red'>().notNull(),
  category: text(),
  delaySecs: integer().notNull(),
  reasons: text().array().notNull(),
  starts: timestamp({ withTimezone: true }),
  ends: timestamp({ withTimezone: true }),
});

/** Answers to inject: the next `remaining` calls whose path has `match` in it. */
export const mockFaults = aeroapiMock.table('faults', {
  id: bigint({ mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
  match: text().notNull(),
  status: integer().notNull(),
  delayMs: integer().notNull(),
  remaining: integer().notNull(),
});

/**
 * The mock data source's own clock (clock.service.ts): from `anchorReal` its time
 * was `anchorWorld`, running `speed` times as fast (0 paused). One row, for
 * data source `mock`; none is the real clock.
 */
export const mockClock = aeroapiMock.table('clock', {
  dataSource: text().primaryKey(),
  anchorReal: timestamp({ withTimezone: true }).notNull(),
  anchorWorld: timestamp({ withTimezone: true }).notNull(),
  speed: doublePrecision().notNull(),
});
