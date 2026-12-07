import { sql } from 'drizzle-orm';
import {
  type AnyPgColumn,
  bigint,
  boolean,
  date,
  doublePrecision,
  foreignKey,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';

import { airlines, airports } from '../reference/reference.table.js';

// The flight data, in the shape docs/DESIGN.md explains: a leg's identity
// (flight_legs) apart from what providers say about it (flight_observations,
// append-only), the current state worked out from those (flight_state), and
// what changed between them (flight_changes), written in the same
// transaction. Saved flights and polling are apart from all of these, so the
// shared flight data doesn't care who saved what.
//
// Every table here has a `data_source` (src/data-source.ts: live, preview): the real data
// and the preview's are separate data sources in one database. A leg's key includes
// it, and every table hanging off a leg carries it in a foreign key with the
// leg's id, so Postgres itself refuses a row pointing into the other data source.

const instant = () => timestamp({ withTimezone: true });
/** Which data source the row is in: live, preview (src/data-source.ts). No default: every write names one. */
const dataSource = () => text().notNull();

/** Our own phases, worked out from the times and flags (flights/phase.ts). */
export const flightPhase = pgEnum('flight_phase', [
  'scheduled',
  'departed',
  'en_route',
  'landed',
  'arrived',
  'cancelled',
  'diverted',
]);

/**
 * One operated flight on one day: carrier, number, origin and the local date
 * it leaves. The scheduled time is not part of the key, so a retimed flight
 * stays the same leg.
 */
export const flightLegs = pgTable(
  'flight_legs',
  {
    id: uuid().primaryKey().defaultRandom(),
    dataSource: dataSource(),
    operatingAirlineIcao: text()
      .notNull()
      .references(() => airlines.icao),
    flightNumber: text().notNull(),
    originIcao: text()
      .notNull()
      .references(() => airports.icao),
    /** Where it leaves, in that airport's zone. */
    localDepartureDate: date({ mode: 'string' }).notNull(),
    /** Which of the number's legs that day, by departure: 1, 2, … */
    legSeq: smallint().notNull().default(1),
    createdAt: instant().notNull().defaultNow(),
  },
  (table) => [
    unique().on(
      table.dataSource,
      table.operatingAirlineIcao,
      table.flightNumber,
      table.originIcao,
      table.localDepartureDate,
    ),
    // What the tables below point at: a leg in the same data source.
    unique().on(table.id, table.dataSource),
  ],
);

/** A leg-keyed table's (leg_id, data_source) → flight_legs (id, data_source), gone with the leg. */
export const sameSourceLeg = (columns: { legId: AnyPgColumn; dataSource: AnyPgColumn }) =>
  foreignKey({
    columns: [columns.legId, columns.dataSource],
    foreignColumns: [flightLegs.id, flightLegs.dataSource],
  }).onDelete('cascade');

/** The numbers a leg is sold under: its own (is_operating) and codeshares. */
export const flightDesignators = pgTable(
  'flight_designators',
  {
    legId: uuid().notNull(),
    dataSource: dataSource(),
    airlineIcao: text().notNull(),
    flightNumber: text().notNull(),
    isOperating: boolean().notNull(),
    /** When a provider last gave it: a codeshare goes FLIGHTAWARE_RETENTION_DAYS after (retention/). */
    receivedAt: instant().notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.legId, table.airlineIcao, table.flightNumber] }),
    index().on(table.dataSource, table.airlineIcao, table.flightNumber),
    index().on(table.dataSource, table.receivedAt),
    sameSourceLeg(table),
  ],
);

/** A provider's own id for a leg (AeroAPI's fa_flight_id). */
export const providerRefs = pgTable(
  'provider_refs',
  {
    dataSource: dataSource(),
    provider: text().notNull(),
    externalId: text().notNull(),
    legId: uuid().notNull(),
    createdAt: instant().notNull().defaultNow(),
    /** When a provider last gave it, as flight_designators.received_at. */
    receivedAt: instant().notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.dataSource, table.provider, table.externalId] }),
    index().on(table.legId),
    index().on(table.dataSource, table.receivedAt),
    sameSourceLeg(table),
  ],
);

/** Aircraft by tail, as providers have named them (the preview's are made up). */
export const aircraft = pgTable(
  'aircraft',
  {
    dataSource: dataSource(),
    registration: text().notNull(),
    typeCode: text(),
    updatedAt: instant().notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.dataSource, table.registration] })],
);

/**
 * Every provider answer about a leg, as it came (payload) and as we read it
 * (normalized). Written once; the state is worked out from these. The
 * retention job clears the payload and the provider's own values in
 * normalized after FLIGHTAWARE_RETENTION_DAYS (retention/rules.ts).
 */
export const flightObservations = pgTable(
  'flight_observations',
  {
    id: bigint({ mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
    legId: uuid().notNull(),
    dataSource: dataSource(),
    provider: text().notNull(),
    /** Why it was asked: add, poll, refresh, search, inbound, aircraft. */
    source: text().notNull(),
    observedAt: instant().notNull(),
    /** The provider's answer as it came; null once cleared (retention/). */
    payload: jsonb(),
    normalized: jsonb().notNull(),
  },
  (table) => [
    index().on(table.legId, table.observedAt),
    index()
      .on(table.dataSource, table.observedAt)
      .where(sql`${table.payload} is not null`),
    sameSourceLeg(table),
  ],
);

/** A leg now: one row per leg, written only with its version (optimistic). */
export const flightState = pgTable(
  'flight_state',
  {
    legId: uuid().primaryKey(),
    dataSource: dataSource(),
    phase: flightPhase().notNull(),
    plannedDestIcao: text()
      .notNull()
      .references(() => airports.icao),
    /** Where it went instead, when diverted. */
    actualDestIcao: text().references(() => airports.icao),
    scheduledOut: instant(),
    estimatedOut: instant(),
    actualOut: instant(),
    scheduledOff: instant(),
    estimatedOff: instant(),
    actualOff: instant(),
    scheduledOn: instant(),
    estimatedOn: instant(),
    actualOn: instant(),
    scheduledIn: instant(),
    estimatedIn: instant(),
    actualIn: instant(),
    depGate: text(),
    depTerminal: text(),
    arrGate: text(),
    arrTerminal: text(),
    baggage: text(),
    aircraftRegistration: text(),
    aircraftTypeCode: text(),
    /** Found only through this data source's provider refs (placement.service.ts). */
    inboundLegId: uuid().references(() => flightLegs.id, { onDelete: 'set null' }),
    inboundExternalId: text(),
    distanceMiles: integer(),
    progressPercent: smallint(),
    /** The provider's own words for the status, kept only as data. */
    providerStatus: text(),
    provider: text().notNull(),
    /** schedule (a timetable only) or live (the provider tracks it). */
    kind: text().notNull(),
    observedAt: instant().notNull(),
    /** The values flight_changes last reported, per field (flights/changes.ts). */
    reported: jsonb().$type<Record<string, string | null>>().notNull().default({}),
    updatedAt: instant().notNull().defaultNow(),
    version: integer().notNull().default(1),
  },
  (table) => [
    index().on(table.dataSource, table.aircraftRegistration),
    // The retention job's sweep, by when the state was last written.
    index().on(table.dataSource, table.observedAt),
    sameSourceLeg(table),
  ],
);

/** What changed, worked out by a generic diff when the state was written. */
export const flightChanges = pgTable(
  'flight_changes',
  {
    id: bigint({ mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
    legId: uuid().notNull(),
    dataSource: dataSource(),
    observationId: bigint({ mode: 'number' })
      .notNull()
      .references(() => flightObservations.id, { onDelete: 'cascade' }),
    /** departure.gate, arrival.estimatedIn, phase … */
    field: text().notNull(),
    old: text(),
    new: text(),
    text: text().notNull(),
    createdAt: instant().notNull(),
  },
  (table) => [
    index().on(table.legId, table.createdAt),
    index().on(table.dataSource, table.createdAt),
    sameSourceLeg(table),
  ],
);

/**
 * The legs being polled: one row while anything has the leg saved. A null
 * next_poll_at means it's finished. Each planned poll is also a Graphile
 * Worker job (jobs/jobs.ts), written with the row; the job's run claims the
 * row (TrackingService.claim), so two pods never poll the same leg.
 */
export const tracking = pgTable(
  'tracking',
  {
    legId: uuid().primaryKey(),
    dataSource: dataSource(),
    nextPollAt: instant(),
    /** Why then: the polling rule that picked it (flights/polling.ts). */
    reason: text().notNull(),
    lastPolledAt: instant(),
    polls: integer().notNull().default(0),
    /** When the aircraft's day (inbound, earlier legs) was last fetched. */
    aircraftFetchedAt: instant(),
    startedAt: instant().notNull().defaultNow(),
  },
  (table) => [
    // The tidy finds rows with no job across data sources (jobs/jobs.ts, reconcile).
    index()
      .on(table.nextPollAt)
      .where(sql`${table.nextPollAt} is not null`),
    sameSourceLeg(table),
  ],
);

/** The last position fetched for a provider's flight, kept ~2 minutes. */
export const flightPositions = pgTable(
  'flight_positions',
  {
    dataSource: dataSource(),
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
