import { Injectable } from '@nestjs/common';
import { and, asc, between, eq, gt, inArray, isNull, lte, or, sql } from 'drizzle-orm';

import { Database } from '../core/database/index.js';
import {
  mockAirportDelays,
  mockAnnouncements,
  mockFaults,
  mockFlights,
  mockGeneratedDates,
} from './aeroapi-mock.table.js';
import type { Made } from './flights.js';
import type { Announcement, Flight } from './model.js';

// The mock's queries, on its own schema (aeroapi-mock.table.ts): its flights
// and what's announced about them, airports' delays and faults to inject
// (what it answered is log.ts's). Times go in and out as ms, as the rest of
// the mock keeps them.

interface AirportDelay {
  airport: string;
  color: 'green' | 'yellow' | 'red';
  category: string | null;
  delaySecs: number;
  reasons: string[];
  starts: number | null;
  ends: number | null;
}

interface Fault {
  match: string;
  status: number;
  delayMs: number;
  count: number;
}

const date = (ms: number) => new Date(ms);

/** The mock's flights and the data source's news of them, in the aeroapi_mock schema. */
@Injectable()
export class MockStore {
  constructor(private readonly database: Database) {}

  private get db() {
    return this.database.db;
  }

  /** Empties every table of the mock's (the app's own are untouched). */
  async reset(): Promise<void> {
    await this.db.execute(
      sql`truncate aeroapi_mock.flights, aeroapi_mock.announcements, aeroapi_mock.generated_dates, aeroapi_mock.served, aeroapi_mock.transitions, aeroapi_mock.requests, aeroapi_mock.airport_delays, aeroapi_mock.faults cascade`,
    );
  }

  // Flights.

  /** Stores flights with their announcements; one already there is left as it is. Returns those stored. */
  insertFlights(made: Made[]): Promise<string[]> {
    return this.db.transaction((tx) => insertFlights(tx, made));
  }

  async flight(faFlightId: string): Promise<Flight | undefined> {
    const [row] = await this.db
      .select({ data: mockFlights.data })
      .from(mockFlights)
      .where(eq(mockFlights.faFlightId, faFlightId));
    return row?.data;
  }

  /** An ident's flights (or the flights sold under it) leaving in [from, to]. */
  async byIdent(ident: string, from: number, to: number): Promise<Flight[]> {
    const rows = await this.db
      .select({ data: mockFlights.data })
      .from(mockFlights)
      .where(
        and(
          between(mockFlights.scheduledOut, date(from), date(to)),
          or(eq(mockFlights.ident, ident), sql`${ident} = any(${mockFlights.codeshares})`),
        ),
      )
      .orderBy(asc(mockFlights.scheduledOut));
    return rows.map((row) => row.data);
  }

  async byRegistration(registration: string, from: number, to: number): Promise<Flight[]> {
    const rows = await this.db
      .select({ data: mockFlights.data })
      .from(mockFlights)
      .where(
        and(
          eq(mockFlights.registration, registration),
          between(mockFlights.scheduledOut, date(from), date(to)),
        ),
      )
      .orderBy(asc(mockFlights.scheduledOut));
    return rows.map((row) => row.data);
  }

  /** Every flight leaving in [from, to], from an origin or any. */
  async leaving(from: number, to: number, origin?: string): Promise<Flight[]> {
    const rows = await this.db
      .select({ data: mockFlights.data })
      .from(mockFlights)
      .where(
        and(
          between(mockFlights.scheduledOut, date(from), date(to)),
          origin === undefined ? undefined : eq(mockFlights.origin, origin),
        ),
      )
      .orderBy(asc(mockFlights.scheduledOut), asc(mockFlights.ident));
    return rows.map((row) => row.data);
  }

  async countFlights(): Promise<number> {
    const [row] = await this.db.select({ n: sql<number>`count(*)::int` }).from(mockFlights);
    return row?.n ?? 0;
  }

  /**
   * Makes the flights of each local date not yet made, in one transaction
   * with marking it made: a request at the same time waits on the mark, so
   * never sees a date half made.
   */
  async makeDates(localDates: string[], make: (localDate: string) => Made[]): Promise<void> {
    await this.db.transaction(async (tx) => {
      const claimed = await tx
        .insert(mockGeneratedDates)
        .values(localDates.map((localDate) => ({ localDate })))
        .onConflictDoNothing()
        .returning({ localDate: mockGeneratedDates.localDate });
      await insertFlights(
        tx,
        claimed.flatMap((row) => make(row.localDate)),
      );
    });
  }

  // Announcements.

  async addAnnouncement(faFlightId: string, announcement: Announcement): Promise<void> {
    await this.db.insert(mockAnnouncements).values(announcementRow(faFlightId, announcement));
  }

  async announcements(faFlightId: string): Promise<Announcement[]> {
    return (await this.announcementsOf([faFlightId])).get(faFlightId) ?? [];
  }

  /** Several flights' announcements in one query, by flight. */
  async announcementsOf(faFlightIds: string[]): Promise<Map<string, Announcement[]>> {
    const byFlight = new Map<string, Announcement[]>(faFlightIds.map((id) => [id, []]));
    if (faFlightIds.length === 0) {
      return byFlight;
    }
    const rows = await this.db
      .select()
      .from(mockAnnouncements)
      .where(inArray(mockAnnouncements.faFlightId, faFlightIds))
      .orderBy(asc(mockAnnouncements.at), asc(mockAnnouncements.id));
    for (const row of rows) {
      byFlight.get(row.faFlightId)?.push({ ...row.data, at: row.at.getTime(), kind: row.kind });
    }
    return byFlight;
  }

  // Airports' delays.

  async addAirportDelay(delay: AirportDelay): Promise<void> {
    await this.db.insert(mockAirportDelays).values({
      ...delay,
      starts: delay.starts === null ? null : date(delay.starts),
      ends: delay.ends === null ? null : date(delay.ends),
    });
  }

  async airportDelays(airport: string, now: number): Promise<AirportDelay[]> {
    const at = date(now);
    const rows = await this.db
      .select()
      .from(mockAirportDelays)
      .where(
        and(
          eq(mockAirportDelays.airport, airport),
          or(isNull(mockAirportDelays.starts), lte(mockAirportDelays.starts, at)),
          or(isNull(mockAirportDelays.ends), gt(mockAirportDelays.ends, at)),
        ),
      )
      .orderBy(asc(mockAirportDelays.id));
    return rows.map((row) => ({
      airport: row.airport,
      color: row.color,
      category: row.category,
      delaySecs: row.delaySecs,
      reasons: row.reasons,
      starts: row.starts?.getTime() ?? null,
      ends: row.ends?.getTime() ?? null,
    }));
  }

  // Faults.

  async addFault(fault: Fault): Promise<void> {
    await this.db.insert(mockFaults).values({
      match: fault.match,
      status: fault.status,
      delayMs: fault.delayMs,
      remaining: fault.count,
    });
  }

  /** The first fault whose match is in the path, used up by one; undefined for none. */
  async takeFault(path: string): Promise<Fault | undefined> {
    const [row] = await this.db
      .update(mockFaults)
      .set({ remaining: sql`${mockFaults.remaining} - 1` })
      .where(
        eq(
          mockFaults.id,
          sql`(select id from aeroapi_mock.faults where remaining > 0 and strpos(${path}, match) > 0 order by id limit 1 for update skip locked)`,
        ),
      )
      .returning();
    return row === undefined
      ? undefined
      : { match: row.match, status: row.status, delayMs: row.delayMs, count: 1 };
  }
}

type Tx = Parameters<Parameters<Database['db']['transaction']>[0]>[0];

async function insertFlights(tx: Tx, made: Made[]): Promise<string[]> {
  if (made.length === 0) {
    return [];
  }
  const stored = await tx
    .insert(mockFlights)
    .values(
      made.map(({ flight }) => ({
        faFlightId: flight.faFlightId,
        ident: flight.ident,
        codeshares: flight.codeshares,
        origin: flight.origin,
        registration: flight.registration,
        scheduledOut: date(flight.scheduledOut),
        source: flight.source,
        data: flight,
      })),
    )
    .onConflictDoNothing()
    .returning({ faFlightId: mockFlights.faFlightId });
  const ids = new Set(stored.map((row) => row.faFlightId));
  const announcements = made
    .filter(({ flight }) => ids.has(flight.faFlightId))
    .flatMap(({ flight, announcements: items }) =>
      items.map((item) => announcementRow(flight.faFlightId, item)),
    );
  if (announcements.length > 0) {
    await tx.insert(mockAnnouncements).values(announcements);
  }
  return [...ids];
}

function announcementRow(faFlightId: string, announcement: Announcement) {
  const { at, kind, ...data } = announcement;
  return { faFlightId, at: date(at), kind, data };
}
