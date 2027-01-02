import type { AirportLayouts } from '../airport-layouts/airport-layouts.service.js';
import type { UsualTerminalService } from '../flights/usual-terminal.service.js';
import { terminalPlaceOf } from './layout-views.js';
import type { GraphqlContext } from './loaders.js';
import type { TerminalPlace } from './models/layout.js';

// The terminal a flight number usually uses (flights/usual-terminal.ts), on
// Departure and Arrival: shown only while the real terminal isn't known, and
// found on the airport's layout as terminalPlace finds one, with no gate. And
// the runway it usually uses, from the same look. For
// departure-gate.resolver.ts and arrival-gate.resolver.ts.

/** What usualTerminal says. */
export const USUAL_TERMINAL = {
  nullable: true,
  description:
    "Added: the terminal this flight number usually uses here, from its last 10 days (FlightAware's style: 4, I, B). Null once the real terminal is known, or when there's no clear usual one.",
};

/** What usualRunway says. */
export const USUAL_RUNWAY = {
  nullable: true,
  description:
    "Added: the runway this flight number usually uses here, from its last 10 days (FlightAware's style: 4L, 26R). Which one it gets depends on the wind, so a guess. Null when there's no clear usual one.",
};

/** What likelyTerminalPlace says. */
export const LIKELY_TERMINAL_PLACE = {
  nullable: true,
  description:
    "Added: the usual terminal found on the airport's layout, as terminalPlace finds a terminal. Null when usualTerminal is, or nothing matches.",
};

/** An end, as its resolver has it. */
interface End {
  terminal: string | null;
  airportIcao: string;
  legId: string | null;
}

/** The end's usual terminal while its real one isn't known; null otherwise. */
export async function usualTerminalOf(
  end: End,
  which: 'departure' | 'arrival',
  context: GraphqlContext,
  usual: UsualTerminalService,
): Promise<string | null> {
  if (end.terminal !== null || end.legId === null) {
    return null;
  }
  const row = await usual.usualFor(context, end.legId);
  return row?.[which] ?? null;
}

/** The end's usual runway. */
export async function usualRunwayOf(
  end: End,
  which: 'departureRunway' | 'arrivalRunway',
  context: GraphqlContext,
  usual: UsualTerminalService,
): Promise<string | null> {
  const row = end.legId === null ? null : await usual.usualFor(context, end.legId);
  return row?.[which] ?? null;
}

/** The usual terminal on the airport's layout, matched with no gate; null when there's none. */
export async function likelyTerminalPlaceOf(
  end: End,
  which: 'departure' | 'arrival',
  context: GraphqlContext,
  services: { usual: UsualTerminalService; layouts: AirportLayouts },
): Promise<TerminalPlace | null> {
  const terminal = await usualTerminalOf(end, which, context, services.usual);
  return terminal === null
    ? null
    : terminalPlaceOf({ terminal, gate: null, airportIcao: end.airportIcao }, services.layouts);
}
