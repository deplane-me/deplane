import { z } from 'zod';

// What a provider says about one flight, in our own terms: every adapter
// (aeroapi/, fake/) maps its answers into this, and nothing past the adapter
// sees a provider's types. Stored as flight_observations.normalized and in
// the search cache, so it has a JSON form (ObservationSchema).

export const TIME_FIELDS = [
  'scheduledOut',
  'estimatedOut',
  'actualOut',
  'scheduledOff',
  'estimatedOff',
  'actualOff',
  'scheduledOn',
  'estimatedOn',
  'actualOn',
  'scheduledIn',
  'estimatedIn',
  'actualIn',
] as const;
export type TimeField = (typeof TIME_FIELDS)[number];
export type Times = Record<TimeField, Date | null>;

const PROVIDERS = ['aeroapi', 'fake'] as const;
export type ProviderName = (typeof PROVIDERS)[number];

const code = z.string().min(1).nullable();

/** An airport as a provider names it: whichever codes it gave, and its zone. */
const AirportRefSchema = z.object({
  icao: code,
  iata: code,
  lid: code,
  timeZone: code,
  name: code,
  city: code,
});
export type AirportRef = z.infer<typeof AirportRefSchema>;

const instant = z.coerce.date().nullable();

const seatCount = z.number().int().min(0);

/**
 * Seats per cabin. US carriers file domestic first class as business, and
 * premium economy is usually counted in economy.
 */
const SeatsSchema = z.object({ first: seatCount, business: seatCount, economy: seatCount });
export type Seats = z.infer<typeof SeatsSchema>;

export const ObservationSchema = z.object({
  provider: z.enum(PROVIDERS),
  /** The provider's id for this flight (AeroAPI's fa_flight_id), once it has one. */
  externalId: code,
  /** live: the provider tracks it; schedule: only the published timetable. */
  kind: z.enum(['live', 'schedule']),
  airlineIcao: z.string().min(3).max(3),
  airlineIata: code,
  /** Digits and suffix: 60. */
  flightNumber: z.string().min(1),
  origin: AirportRefSchema,
  /** Where it's going now: on a diversion, the provider's new destination. */
  destination: AirportRefSchema,
  /** On a diversion, where it was going, when the provider says; else null. */
  plannedDestination: AirportRefSchema.nullable(),
  cancelled: z.boolean(),
  diverted: z.boolean(),
  times: z.object({
    scheduledOut: instant,
    estimatedOut: instant,
    actualOut: instant,
    scheduledOff: instant,
    estimatedOff: instant,
    actualOff: instant,
    scheduledOn: instant,
    estimatedOn: instant,
    actualOn: instant,
    scheduledIn: instant,
    estimatedIn: instant,
    actualIn: instant,
  }),
  departureGate: code,
  departureTerminal: code,
  arrivalGate: code,
  arrivalTerminal: code,
  baggage: code,
  /**
   * The runways it took off from and landed on (4L, 26R), once it has. Default
   * to null, as `seats` does.
   */
  departureRunway: code.default(null),
  arrivalRunway: code.default(null),
  registration: code,
  aircraftType: code,
  /**
   * The airline's seats per cabin, when the provider gives them: null when
   * it doesn't. Defaults to null so observations stored before it existed
   * still parse.
   */
  seats: SeatsSchema.nullable().default(null),
  inboundExternalId: code,
  /** The same flight's other numbers, as ICAO idents: ACA6060. */
  codeshares: z.array(z.string()),
  distanceMiles: z.number().int().nullable(),
  progressPercent: z.number().int().nullable(),
  /** The provider's own status words, kept as data only. */
  status: z.string().nullable(),
});
export type Observation = z.infer<typeof ObservationSchema>;

/** An observation with the provider's raw record beside it, for flight_observations. */
export interface Observed {
  observation: Observation;
  raw: unknown;
}

/** The JSON an observation is stored as (dates as ISO strings). */
export const toJson = (observation: Observation): unknown =>
  JSON.parse(JSON.stringify(observation));

export const emptyTimes = (): Times => ({
  scheduledOut: null,
  estimatedOut: null,
  actualOut: null,
  scheduledOff: null,
  estimatedOff: null,
  actualOff: null,
  scheduledOn: null,
  estimatedOn: null,
  actualOn: null,
  scheduledIn: null,
  estimatedIn: null,
  actualIn: null,
});

/** Just the 12 times, from anything that has them (a flight_state row). */
export const pickTimes = (from: Times): Times => ({
  scheduledOut: from.scheduledOut,
  estimatedOut: from.estimatedOut,
  actualOut: from.actualOut,
  scheduledOff: from.scheduledOff,
  estimatedOff: from.estimatedOff,
  actualOff: from.actualOff,
  scheduledOn: from.scheduledOn,
  estimatedOn: from.estimatedOn,
  actualOn: from.actualOn,
  scheduledIn: from.scheduledIn,
  estimatedIn: from.estimatedIn,
  actualIn: from.actualIn,
});

/** The departure to go by: gate out, else wheels off, as best known. */
export function departureOf(times: Times): Date | null {
  return (
    times.actualOut ??
    times.estimatedOut ??
    times.scheduledOut ??
    times.actualOff ??
    times.estimatedOff ??
    times.scheduledOff
  );
}

/** The scheduled departure: gate out, else wheels off. */
export function scheduledDepartureOf(times: Times): Date | null {
  return times.scheduledOut ?? times.scheduledOff;
}

/** The arrival to go by: gate in, else wheels on, as best known. */
export function arrivalOf(times: Times): Date | null {
  return (
    times.actualIn ??
    times.estimatedIn ??
    times.scheduledIn ??
    times.actualOn ??
    times.estimatedOn ??
    times.scheduledOn
  );
}
