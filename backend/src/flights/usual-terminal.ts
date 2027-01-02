import type { DataSource } from '../data-source.js';
import type { Observation, Times } from '../providers/observation.js';

// The terminal a flight number usually uses, from its own recent legs: days
// before the airline gives the real one, the app can say "usually Terminal
// 4". The same legs give its usual runways, for where it's likely taxiing. Plain functions (usual-terminal.spec.ts); usual-terminal.service.ts
// decides when to look, and looks.

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

/** How far back the look goes: /flights/{ident} keeps about 10 days. */
export const LOOK_BACK_MS = 10 * DAY;
/** A flight leaving sooner than this isn't looked for: its real terminal is near. */
const LOOK_BEFORE_MS = 6 * HOUR;
/** The fewest legs that must agree before a terminal is "usual": one is too thin. */
const AGREEING = 2;

/** The usual terminals and runways: each null when there's no clear one. */
export interface Usual {
  departure: string | null;
  arrival: string | null;
  departureRunway: string | null;
  arrivalRunway: string | null;
}

const leftAt = (leg: Observation): number =>
  (leg.times.scheduledOut ?? leg.times.scheduledOff ?? new Date(0)).getTime();

/** What these legs most often have (a terminal, a runway), at least AGREEING of them; a tie goes to the most recent. */
function usualOf(legs: Observation[], of: (leg: Observation) => string | null): string | null {
  const seen = new Map<string, { count: number; latest: number }>();
  for (const leg of legs) {
    const value = of(leg);
    if (value !== null) {
      const was = seen.get(value) ?? { count: 0, latest: 0 };
      seen.set(value, { count: was.count + 1, latest: Math.max(was.latest, leftAt(leg)) });
    }
  }
  const [best] = [...seen.entries()].toSorted(
    ([, a], [, b]) => b.count - a.count || b.latest - a.latest,
  );
  return best !== undefined && best[1].count >= AGREEING ? best[0] : null;
}

/**
 * From the number's recent legs, the terminal and runway it usually leaves
 * `origin` from and reaches `destination` at: the most common among the legs
 * between the same airports (not cancelled, and, for arrivals, not diverted),
 * at least two agreeing, a tie to the most recent.
 */
export function usualTerminals(legs: Observation[], origin: string, destination: string): Usual {
  const flown = legs.filter((leg) => !leg.cancelled);
  const leaving = flown.filter((leg) => leg.origin.icao === origin);
  const landing = flown.filter((leg) => !leg.diverted && leg.destination.icao === destination);
  return {
    departure: usualOf(leaving, (leg) => leg.departureTerminal),
    arrival: usualOf(landing, (leg) => leg.arrivalTerminal),
    departureRunway: usualOf(leaving, (leg) => leg.departureRunway),
    arrivalRunway: usualOf(landing, (leg) => leg.arrivalRunway),
  };
}

/** A saved flight, as much of its record (store.ts's FlightRecord) as the look needs. */
export interface Flight {
  id: string;
  legId: string | null;
  dataSource: DataSource;
  airlineIcao: string;
  flightNumber: string;
  originIcao: string;
  destinationIcao: string;
  depTerminal: string | null;
  arrTerminal: string | null;
  times: Times;
}

/** What a saved flight is, for deciding whether to look. */
export interface Lookable {
  depTerminal: string | null;
  arrTerminal: string | null;
  /** When it leaves (scheduled, or as estimated), if known. */
  leaves: Date | null;
}

/**
 * Whether a saved flight is worth one look for its usual terminals, and why
 * (or why not), as the audit trail records it: only while it leaves more
 * than 6 hours from now and an end has no terminal yet.
 */
export function shouldLook(flight: Lookable, now: Date): { look: boolean; why: string } {
  if (flight.depTerminal !== null && flight.arrTerminal !== null) {
    return { look: false, why: 'both terminals are known' };
  }
  if (flight.leaves === null) {
    return { look: false, why: 'no departure time to look before' };
  }
  if (flight.leaves.getTime() - now.getTime() <= LOOK_BEFORE_MS) {
    return { look: false, why: 'it leaves within 6 hours: the real terminal is near' };
  }
  const missing = flight.depTerminal === null ? 'departure' : 'arrival';
  return { look: true, why: `no ${missing} terminal yet, and it leaves in over 6 hours` };
}
