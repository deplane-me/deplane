import { and, desc, eq, inArray, isNotNull, ne } from 'drizzle-orm';

import type { DataSource } from '../data-source.js';
import { flightId } from '../flights/flight-id.js';
import type { Phase } from '../flights/phase.js';
import { pickTimes, type Times } from '../providers/observation.js';
import { airlines, airports } from '../reference/reference.table.js';
import {
  flightChanges,
  flightLegs,
  flightState,
  saversOf,
  sourced,
  tracking,
} from '../sourced/gate.js';
import type { Tx } from './outbox.js';

// A stored flight as the pushes see it: its codes, cities and zones, its
// phase and times, read from one data source's rows. What alerts.ts and
// activity.ts work from.

export interface PushAirport {
  icao: string;
  iata: string | null;
  city: string | null;
  /** ISO 3166: "US". */
  countryCode: string | null;
  timeZone: string;
}

export interface PushView {
  flightId: string;
  airlineIcao: string;
  airlineIata: string | null;
  /** "United Airlines". */
  airlineName: string | null;
  number: string;
  origin: PushAirport;
  /** As booked: a diversion is `divertedTo`. */
  destination: PushAirport;
  divertedTo: PushAirport | null;
  phase: Phase;
  times: Times;
  depGate: string | null;
  /** The departure gate before this one, and when it changed; null when it hasn't. */
  gateMoved: { was: string; at: Date } | null;
  depTerminal: string | null;
  arrGate: string | null;
  arrTerminal: string | null;
  baggage: string | null;
  observedAt: Date;
  /** Its next poll as stored (tracking.next_poll_at): null when it isn't polled any more, or isn't tracked. */
  nextPollAt: Date | null;
  /** The other saved flights, in its data source, leaving from where it lands: its connection is one of them (connection.ts). */
  onward: PushLeg[];
}

/** A saved flight out of where another lands, as its connection needs it. */
export interface PushLeg {
  flightId: string;
  airlineIcao: string;
  airlineIata: string | null;
  number: string;
  origin: PushAirport;
  /** Where it goes: the diversion airport when diverted. */
  destination: PushAirport;
  phase: Phase;
  times: Times;
  depGate: string | null;
  depTerminal: string | null;
  arrTerminal: string | null;
}

/** An airport as the pushes write it: IATA, else ICAO. */
export const codeOf = (airport: PushAirport): string => airport.iata ?? airport.icao;

/** "YX 5772 · DCA to LGA": IATA codes when known, the booked destination. */
export function titleOf(view: PushView): string {
  const airline = view.airlineIata ?? view.airlineIcao;
  return `${airline} ${view.number} · ${codeOf(view.origin)} to ${codeOf(view.destination)}`;
}

/** Its airports, by ICAO; one the reference data lacks keeps its code, in UTC. */
async function airportsOf(tx: Tx, icaos: string[]): Promise<(icao: string) => PushAirport> {
  const found = await tx.select().from(airports).where(inArray(airports.icao, icaos));
  return (icao) => {
    const row = found.find((each) => each.icao === icao);
    return {
      icao,
      iata: row?.iata ?? null,
      city: row?.city ?? null,
      countryCode: row?.countryCode ?? null,
      timeZone: row?.timeZone ?? 'UTC',
    };
  };
}

/** A leg's id as the API gives it. */
const idOf = (leg: typeof flightLegs.$inferSelect): string =>
  flightId({
    airlineIcao: leg.operatingAirlineIcao,
    flightNumber: leg.flightNumber,
    originIcao: leg.originIcao,
    localDepartureDate: leg.localDepartureDate,
  });

/** Its latest change of departure gate, as the API's `gateWas` and `gateChangedAt`; null when there's none, or it's back at that gate. */
async function gateMovedOf(
  tx: Tx,
  dataSource: DataSource,
  legId: string,
  gate: string | null,
): Promise<PushView['gateMoved']> {
  const [moved] = await sourced(tx, dataSource)
    .select({ was: flightChanges.old, at: flightChanges.createdAt })
    .from(flightChanges)
    .where(
      and(
        eq(flightChanges.legId, legId),
        eq(flightChanges.field, 'departure.gate'),
        isNotNull(flightChanges.old),
      ),
    )
    .orderBy(desc(flightChanges.createdAt), desc(flightChanges.id))
    .limit(1);
  const was = moved?.was ?? null;
  return moved === undefined || was === null || gate === null || was === gate
    ? null
    : { was, at: moved.at };
}

type Saver = Awaited<ReturnType<typeof saversOf>>[number];

/** Who a save is for: a user's own travel, or one friend's (by name). */
const travellerOf = (saver: Saver): string =>
  JSON.stringify([saver.userId, saver.forFriend, saver.forFriend ? saver.friendName : null]);

/**
 * Of these saves, the other legs saved for whoever `legId` is saved for: by
 * `forUser` (whose pushes these are), else by anyone.
 */
function sameTraveller(savers: Saver[], legId: string, forUser: string | undefined): Set<string> {
  const travellers = new Set(
    savers
      .filter((saver) => saver.legId === legId)
      .filter((saver) => forUser === undefined || saver.userId === forUser)
      .map((saver) => travellerOf(saver)),
  );
  return new Set(
    savers
      .filter((saver) => saver.legId !== legId && travellers.has(travellerOf(saver)))
      .map((saver) => saver.legId),
  );
}

/**
 * The saved legs in this data source leaving from where `legId` lands
 * (`arriving`: its diversion airport, if diverted), but `legId`: where it may
 * connect to. Only ones saved for whoever `legId` is saved for: by the same
 * user, both their own or both for the same friend, so your flight never
 * connects to one you track for someone else. Stored state only, never a
 * provider.
 */
async function onwardFrom(
  tx: Tx,
  dataSource: DataSource,
  arriving: { actualDestIcao: string | null; plannedDestIcao: string },
  legId: string,
  forUser: string | undefined,
): Promise<PushLeg[]> {
  const icao = arriving.actualDestIcao ?? arriving.plannedDestIcao;
  const leaving = await sourced(tx, dataSource)
    .select({
      leg: flightLegs,
      state: flightState,
      airlineIata: airlines.iata,
    })
    .from(flightLegs)
    .innerJoin(flightState, eq(flightState.legId, flightLegs.id))
    .leftJoin(airlines, eq(airlines.icao, flightLegs.operatingAirlineIcao))
    .where(and(eq(flightLegs.originIcao, icao), ne(flightLegs.id, legId)));
  const saved = sameTraveller(
    await saversOf(tx, dataSource, [legId, ...leaving.map((row) => row.leg.id)]),
    legId,
    forUser,
  );
  const rows = leaving.filter((row) => saved.has(row.leg.id));
  if (rows.length === 0) {
    return [];
  }
  const goingTo = ({ state }: (typeof rows)[number]) =>
    state.actualDestIcao ?? state.plannedDestIcao;
  const airport = await airportsOf(tx, [icao, ...rows.map((row) => goingTo(row))]);
  return rows.map((row) => ({
    flightId: idOf(row.leg),
    airlineIcao: row.leg.operatingAirlineIcao,
    airlineIata: row.airlineIata,
    number: row.leg.flightNumber,
    origin: airport(row.leg.originIcao),
    destination: airport(goingTo(row)),
    phase: row.state.phase,
    times: pickTimes(row.state),
    depGate: row.state.depGate,
    depTerminal: row.state.depTerminal,
    arrTerminal: row.state.arrTerminal,
  }));
}

/**
 * A stored leg as the pushes need it, from this data source's rows (in the
 * transaction); its onward flights `forUser`'s saved ones (anyone's, without).
 */
export async function viewOf(
  tx: Tx,
  dataSource: DataSource,
  legId: string,
  forUser?: string,
): Promise<PushView | undefined> {
  const [row] = await sourced(tx, dataSource)
    .select()
    .from(flightLegs)
    .innerJoin(flightState, eq(flightState.legId, flightLegs.id))
    .leftJoin(tracking, eq(tracking.legId, flightLegs.id))
    .where(eq(flightLegs.id, legId));
  if (row === undefined) {
    return undefined;
  }
  const { flight_legs: leg, flight_state: state, tracking: polling } = row;
  const icaos = [leg.originIcao, state.plannedDestIcao, state.actualDestIcao].filter(
    (icao) => icao !== null,
  );
  // One after the other: a transaction is one session.
  const airport = await airportsOf(tx, icaos);
  const [airline] = await tx
    .select({ iata: airlines.iata, name: airlines.name })
    .from(airlines)
    .where(eq(airlines.icao, leg.operatingAirlineIcao));
  return {
    flightId: idOf(leg),
    airlineIcao: leg.operatingAirlineIcao,
    airlineIata: airline?.iata ?? null,
    airlineName: airline?.name ?? null,
    number: leg.flightNumber,
    origin: airport(leg.originIcao),
    destination: airport(state.plannedDestIcao),
    divertedTo: state.actualDestIcao === null ? null : airport(state.actualDestIcao),
    phase: state.phase,
    times: pickTimes(state),
    depGate: state.depGate,
    gateMoved: await gateMovedOf(tx, dataSource, legId, state.depGate),
    depTerminal: state.depTerminal,
    arrGate: state.arrGate,
    arrTerminal: state.arrTerminal,
    baggage: state.baggage,
    observedAt: state.observedAt,
    nextPollAt: polling?.nextPollAt ?? null,
    onward: await onwardFrom(tx, dataSource, state, legId, forUser),
  };
}
