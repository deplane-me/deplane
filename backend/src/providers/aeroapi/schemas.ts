import { z } from 'zod';

// AeroAPI v4's responses, only the fields this app reads, written by hand
// from FlightAware's OpenAPI spec (4.17.1; the spec isn't in this repo).
// Its answers are untrusted input: each is parsed here before mapping, and
// anything else in them is dropped. Fields the spec marks nullable are
// nullish here, so a missing one reads as null too.

const text = z.string().nullish();
const instant = z.iso.datetime({ offset: true }).nullish();
const whole = z.number().int().nullish();

const Endpoint = z.object({
  code: text,
  code_icao: text,
  code_iata: text,
  code_lid: text,
  timezone: text,
  name: text,
  city: text,
});

/** A flight, as /flights/{ident} and the airport boards return it. */
export const FlightSchema = z.object({
  ident: z.string(),
  ident_icao: text,
  ident_iata: text,
  fa_flight_id: z.string(),
  operator_icao: text,
  operator_iata: text,
  flight_number: text,
  registration: text,
  inbound_fa_flight_id: text,
  codeshares: z.array(z.string()).nullish(),
  diverted: z.boolean().nullish(),
  cancelled: z.boolean().nullish(),
  origin: Endpoint.nullish(),
  destination: Endpoint.nullish(),
  progress_percent: whole,
  status: text,
  aircraft_type: text,
  route_distance: whole,
  /** Seats per cabin; null until a flight is near, and for some airlines always. */
  seats_cabin_first: whole,
  seats_cabin_business: whole,
  seats_cabin_coach: whole,
  baggage_claim: text,
  actual_runway_off: text,
  actual_runway_on: text,
  gate_origin: text,
  gate_destination: text,
  terminal_origin: text,
  terminal_destination: text,
  type: text,
  scheduled_out: instant,
  estimated_out: instant,
  actual_out: instant,
  scheduled_off: instant,
  estimated_off: instant,
  actual_off: instant,
  scheduled_on: instant,
  estimated_on: instant,
  actual_on: instant,
  scheduled_in: instant,
  estimated_in: instant,
  actual_in: instant,
});
export type AeroFlight = z.infer<typeof FlightSchema>;

const pages = { num_pages: z.number().int().nullish() };

export const FlightsResponse = z.object({ flights: z.array(FlightSchema), ...pages });

/** Where a flight was at an instant, as /flights/{id}/track lists them. */
const TrackPositionSchema = z.object({
  timestamp: z.iso.datetime({ offset: true }),
  latitude: z.number(),
  longitude: z.number(),
  /** In hundreds of feet. */
  altitude: z.number().nullish(),
  /** In knots. */
  groundspeed: z.number().nullish(),
  heading: z.number().nullish(),
});
export type AeroTrackPosition = z.infer<typeof TrackPositionSchema>;

export const TrackResponse = z.object({ positions: z.array(TrackPositionSchema) });

/** A timetable entry, from /schedules. */
export const ScheduledSchema = z.object({
  ident: z.string(),
  ident_icao: text,
  ident_iata: text,
  actual_ident: text,
  actual_ident_icao: text,
  actual_ident_iata: text,
  aircraft_type: text,
  scheduled_in: instant,
  scheduled_out: instant,
  origin: text,
  origin_icao: text,
  origin_iata: text,
  origin_lid: text,
  destination: text,
  destination_icao: text,
  destination_iata: text,
  destination_lid: text,
  fa_flight_id: text,
  /** Seats per cabin as the airline files them; all three 0 when unknown. */
  seats_cabin_first: whole,
  seats_cabin_business: whole,
  seats_cabin_coach: whole,
});
export type AeroScheduled = z.infer<typeof ScheduledSchema>;
export const SchedulesResponse = z.object({ scheduled: z.array(ScheduledSchema), ...pages });

/** /operators/{id}: only the codes, name and country are read and kept. */
export const OperatorResponse = z.object({
  icao: text,
  iata: text,
  name: z.string(),
  country: text,
});

export const AirportResponse = z.object({
  airport_code: z.string(),
  code_icao: text,
  code_iata: text,
  code_lid: text,
  name: z.string(),
  city: text,
  country_code: text,
  latitude: z.number(),
  longitude: z.number(),
  timezone: z.string(),
});

/**
 * GET /account/usage (spec 4.30.0): the key's calls and their cost since
 * `start`. Only the totals are read; FlightAware updates them every 10
 * minutes.
 */
export const AccountUsageResponse = z.object({
  total_calls: z.number().int(),
  total_cost: z.number(),
});
