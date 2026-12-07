import type { Tone } from '@/components/board/tone.ts';

import { clockTime } from './text.ts';

// A tracked flight as the board shows it, ported from the Mac app's
// FlightLine (platforms/macos/App/Models/DashboardText.swift) with its tests
// (flights.spec.ts, after DashboardTests.swift). The shapes are the parts of
// GraphQL's Flight these read, so any query's flight fits.

export interface FlightLike {
  id: string;
  number: string;
  airline: { iata?: string | null; icao?: string | null };
  phase: string;
  nextPollAt?: string | null;
  progress?: number | null;
  origin?: { iata?: string | null; icao: string } | null;
  destination?: { iata?: string | null; icao: string } | null;
  departure?: {
    scheduledOut?: string | null;
    estimatedOut?: string | null;
    timeZone?: string | null;
  } | null;
}

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;

/** "UA 60", or "UAL 60" for an airline with no IATA code. */
export const flightName = (flight: Pick<FlightLike, 'airline' | 'number'>): string =>
  `${flight.airline.iata ?? flight.airline.icao ?? ''} ${flight.number}`.trim();

/** An airport's code: its IATA, else its ICAO. */
const airportCode = (airport: { iata?: string | null; icao: string } | null | undefined) =>
  airport === null || airport === undefined ? '—' : (airport.iata ?? airport.icao);

/** "EWR → SFO". */
export const routeText = (flight: Pick<FlightLike, 'origin' | 'destination'>): string =>
  `${airportCode(flight.origin)} → ${airportCode(flight.destination)}`;

/**
 * A flight's name from its id when it isn't tracked: "UAL2012-KEWR-2026-11-27"
 * is "UAL 2012" (ActivityText.flightName).
 */
export function flightNameOf(
  id: string | null | undefined,
  flights: readonly Pick<FlightLike, 'id' | 'airline' | 'number'>[],
): string {
  if (id === null || id === undefined) {
    return 'A flight';
  }
  const tracked = flights.find((flight) => flight.id === id);
  if (tracked !== undefined) {
    return flightName(tracked);
  }
  const ident = id.split('-')[0] ?? id;
  const digit = ident.search(/\d/u);
  return digit <= 0 ? ident : `${ident.slice(0, digit)} ${ident.slice(digit)}`;
}

/** How late it leaves by its estimate, in minutes (before it has); null without both times. */
export function minutesLate(flight: FlightLike): number | null {
  const scheduled = flight.departure?.scheduledOut;
  const estimated = flight.departure?.estimatedOut;
  if (
    scheduled === null ||
    scheduled === undefined ||
    estimated === null ||
    estimated === undefined
  ) {
    return null;
  }
  return Math.round((Date.parse(estimated) - Date.parse(scheduled)) / 60_000);
}

/**
 * The status tag and its tone: "IN THE AIR" (air), "25 MIN LATE" (late),
 * "CANCELLED" (broken), "DIVERTED" (late), "LANDED" (neutral), "ON TIME"
 * (ok, leaving within the day), else the day it leaves, "SAT 12 DEC"
 * (neutral), in its origin's zone (FlightLine.status).
 */
export function flightStatus(flight: FlightLike, now: Date): { text: string; tone: Tone } {
  switch (flight.phase) {
    case 'DEPARTED':
    case 'EN_ROUTE':
      return { text: 'IN THE AIR', tone: 'air' };
    case 'CANCELLED':
      return { text: 'CANCELLED', tone: 'broken' };
    case 'DIVERTED':
      return { text: 'DIVERTED', tone: 'late' };
    case 'LANDED':
    case 'ARRIVED':
      return { text: 'LANDED', tone: 'neutral' };
    default:
  }
  const late = minutesLate(flight);
  if (late !== null && late >= 5) {
    return { text: `${String(late)} MIN LATE`, tone: 'late' };
  }
  const leaves = flight.departure?.scheduledOut;
  if (leaves === null || leaves === undefined) {
    return { text: 'SCHEDULED', tone: 'neutral' };
  }
  if (Date.parse(leaves) - now.getTime() < DAY_MS) {
    return { text: 'ON TIME', tone: 'ok' };
  }
  const day = new Intl.DateTimeFormat('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: flight.departure?.timeZone ?? undefined,
  }).format(new Date(leaves));
  return { text: day.replaceAll(',', '').toUpperCase(), tone: 'neutral' };
}

/** A tone for a flight's dot (the sidebar's tracked flights): its status's. */
export const flightTone = (flight: FlightLike, now: Date): Tone => flightStatus(flight, now).tone;

/** The part of the route flown, 0–1 (FlightLine.flown). */
export function flown(flight: FlightLike): number {
  switch (flight.phase) {
    case 'LANDED':
    case 'ARRIVED':
      return 1;
    case 'DEPARTED':
    case 'EN_ROUTE':
      return Math.min(1, Math.max(0, flight.progress ?? 0));
    default:
      return 0;
  }
}

/**
 * The line under a flight: "next in 4 min", "next 7:55 PM", "next Fri 9 AM",
 * "polling now", "not polling" (FlightLine.nextPoll), in `timeZone` (the
 * browser's when not given).
 */
export function nextPollLine(flight: FlightLike, now: Date, timeZone?: string): string {
  if (flight.nextPollAt === null || flight.nextPollAt === undefined) {
    return 'not polling';
  }
  const at = new Date(flight.nextPollAt);
  const ahead = at.getTime() - now.getTime();
  if (ahead <= 0) {
    return 'polling now';
  }
  if (ahead < HOUR_MS) {
    return `next in ${String(Math.max(1, Math.floor(ahead / 60_000)))} min`;
  }
  const dayOf = (date: Date) =>
    new Intl.DateTimeFormat('en-CA', { dateStyle: 'short', timeZone }).format(date);
  if (dayOf(at) === dayOf(now)) {
    return `next ${clockTime(at, timeZone)}`;
  }
  const weekday = new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone }).format(at);
  return `next ${weekday} ${clockTime(at, timeZone)}`;
}

/** The soonest poll still to come among the flights (or due now): null with none planned (Overview.nextPoll). */
export function nextPoll(flights: readonly Pick<FlightLike, 'nextPollAt'>[]): Date | null {
  const times = flights
    .map((flight) => flight.nextPollAt)
    .filter((at): at is string => at !== null && at !== undefined)
    .map((at) => Date.parse(at));
  return times.length === 0 ? null : new Date(Math.min(...times));
}
