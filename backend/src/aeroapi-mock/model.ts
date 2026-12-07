// What the database keeps about a flight: its schedule and the plan its
// scenario made (how it really goes), and the announcements that tell the
// data source about it, each at the instant it becomes known.

/** How a flight really goes, in minutes against its schedule. */
export interface Physical {
  /** Gate out against the (delayed) departure: negative is early. */
  pushback: number;
  taxiOut: number;
  air: number;
  taxiIn: number;
  /** Before take-off, how far the air-time estimate is from the scheduled one. */
  estimateBias: number;
  /** In the air, how far the landing estimate wanders from the real one, at most. */
  drift: number;
  /** FlightAware sees only runway times: never gate out or in. */
  runwayOnly: boolean;
  /** A diversion lands this long after it's declared. */
  divertAir: number;
  /** Seconds after gate out before FlightAware reports it (take-off and landing show at once). */
  outSeenAfter: number;
  /** Seconds after gate in before FlightAware reports it. */
  inSeenAfter: number;
  /** FlightAware's gate-arrival estimate against the real one (it froze 10 min early on RPA 5726). */
  inEstimateError: number;
  /** Whether a baggage belt is ever given (DL 939 never had one). */
  baggage: boolean;
}

export interface Flight {
  faFlightId: string;
  /** The operator's designator, ICAO: UAL500. */
  ident: string;
  airlineIcao: string;
  flightNumber: string;
  origin: string;
  destination: string;
  /** The origin's local date of gate out. */
  localDate: string;
  scheduledOut: number;
  scheduledOff: number;
  scheduledOn: number;
  scheduledIn: number;
  aircraftType: string;
  registration: string;
  codeshares: string[];
  inboundFaFlightId: string | null;
  terminalOrigin: string | null;
  gateOrigin: string | null;
  terminalDestination: string | null;
  gateDestination: string | null;
  baggageClaim: string | null;
  scenario: string;
  jitter: boolean;
  physical: Physical;
  /** Made from the timetable, or by the admin API. */
  source: 'timetable' | 'admin';
}

export type AnnouncementKind = 'delay' | 'cancel' | 'divert' | 'gate_origin' | 'gate_destination';

export interface Announcement {
  /** When it becomes known (ms). */
  at: number;
  kind: AnnouncementKind;
  /** delay: how many minutes more. */
  minutes?: number;
  /** gate_origin, gate_destination: the new gate. */
  gate?: string;
  /** divert: the alternate (ICAO). */
  to?: string;
  source: 'scenario' | 'admin';
}
