import tzLookup from '@photostructure/tz-lookup';
import { z } from 'zod';

import type { Kind } from '../audit/events.js';
import { days } from '../time.js';

// What of FlightAware's is raw and goes, and what's kept, as plain data and
// functions (rules.spec.ts). The retention job (retention.service.ts) applies
// them; docs/flightaware-data.md explains them, table by table.

/**
 * The most FlightAware's AeroAPI licenses allow raw data to be stored: 30
 * days from the date first received (Personal item 11, Standard and Premium
 * item 9 under "Licensee Shall Not"). FLIGHTAWARE_RETENTION_DAYS may not be
 * more (env.ts).
 */
export const LICENSE_DAYS = 30;

/** The default: five days inside the licenses' 30, so a day the job can't run costs nothing. */
export const DEFAULT_DAYS = 25;

/** The instant before which a value received is past its time. */
export const cutoffOf = (now: Date, retentionDays: number): Date =>
  new Date(now.getTime() - days(retentionDays));

/**
 * A leg's changes (flight_changes.field, flight_state.reported's keys) that
 * hold FlightAware's values as it gave them: gates, terminals, the belt, the
 * tail number and the aircraft type. A saved flight keeps them, as part of
 * its user's flight log; they go from a flight nobody has saved, and from
 * every flight in a purge (clear.ts, `keepLog`). Times, the phase and a
 * diversion's airport stay on both.
 */
export const RAW_CHANGE_FIELDS = [
  'departure.gate',
  'departure.terminal',
  'arrival.gate',
  'arrival.terminal',
  'arrival.baggage',
  'aircraft.registration',
  'aircraft.typeCode',
] as const;

/**
 * The audit trail's kinds that hold none of FlightAware's data: the
 * server's own doings (pairing, invites, members, settings, devices, saves,
 * APNs' answers, this job's counts). These keep the trail's 90 days; every
 * other kind in the live data source (polls, provider calls with their
 * answers, ingests, pushes with their payloads, the phone's reports) goes at
 * FLIGHTAWARE_RETENTION_DAYS.
 */
export const KINDS_WITHOUT_FLIGHT_DATA: readonly Kind[] = [
  'pairing.created',
  'pairing.redeemed',
  'pairing.refused',
  'pairing.revoked',
  'invite.created',
  'invite.redeemed',
  'invite.revoked',
  'user.removed',
  'user.renamed',
  'user.owner_changed',
  'user.merged',
  'user.disabled',
  'user.enabled',
  'flight.shared',
  'flight.unshared',
  'settings.changed',
  'device.registered',
  'device.removed',
  'device.taken_over',
  'device.notify',
  'token.dropped',
  'flight.saved',
  'flight.unsaved',
  'flight.removed',
  'apns.attempt',
  'flightaware.retention',
];

const Codes = z.object({ icao: z.unknown(), iata: z.unknown(), lid: z.unknown() });
const Fields = z.record(z.string(), z.unknown());

/** An airport's codes in an observation, without the names and zone a provider gave with them. */
function codesOnly(ref: unknown): unknown {
  const parsed = Codes.safeParse(ref);
  if (!parsed.success) {
    return null;
  }
  const { icao, iata, lid } = parsed.data;
  return {
    icao: icao ?? null,
    iata: iata ?? null,
    lid: lid ?? null,
    timeZone: null,
    name: null,
    city: null,
  };
}

/**
 * An observation as kept past its time (flight_observations.normalized):
 * Deplane's reading of it, without FlightAware's own values. Kept: which
 * flight (airline, number, its airports' codes), the 12 times, cancelled and
 * diverted, the distance and progress. Cleared: the fa_flight_id and the
 * inbound flight's, gates, terminals, the belt, the tail number, the
 * aircraft type, the seat counts, the codeshares, FlightAware's status
 * words, and the airports' names, cities and zones. Still an Observation
 * (providers/observation.ts) in shape: what's cleared is null, or none.
 */
export function reducedObservation(normalized: unknown): unknown {
  const parsed = Fields.safeParse(normalized);
  if (!parsed.success) {
    return normalized;
  }
  const observation = parsed.data;
  return {
    ...observation,
    externalId: null,
    origin: codesOnly(observation.origin),
    destination: codesOnly(observation.destination),
    plannedDestination: codesOnly(observation.plannedDestination),
    departureGate: null,
    departureTerminal: null,
    arrivalGate: null,
    arrivalTerminal: null,
    baggage: null,
    registration: null,
    aircraftType: null,
    seats: null,
    inboundExternalId: null,
    codeshares: [],
    status: null,
  };
}

/**
 * An airport's IANA zone worked out from its coordinates (as the seed's are,
 * scripts/build-reference.ts), for an airport reduced to its codes: its
 * flights' times still read in local time. Null when there are no
 * coordinates, or they're not a place.
 */
export function zoneAt(latitude: number | null, longitude: number | null): string | null {
  if (latitude === null || longitude === null) {
    return null;
  }
  try {
    return tzLookup(latitude, longitude);
  } catch {
    return null;
  }
}
