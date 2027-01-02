import type { AirportLayouts, StoredLayout } from '../airport-layouts/airport-layouts.service.js';
import { matchGate } from '../airport-layouts/gates.js';
import {
  ATTRIBUTION,
  type LayoutArea as StoredArea,
  type LayoutGate as StoredGate,
  type LayoutLine as StoredLine,
  type LonLat,
} from '../airport-layouts/layout.js';
import { matchTerminal, namesWithGates } from '../airport-layouts/terminals.js';
import {
  type AirportLayout,
  GateMatch,
  type GatePlace,
  type LayoutArea,
  type LayoutGate,
  type LayoutLine,
  TerminalMatch,
  type TerminalPlace,
} from './models/layout.js';
import type { Coordinates } from './models/reference.js';

// An airport's layout from OpenStreetMap (src/airport-layouts/) as the
// schema's types, and where an end's gate and terminal are on it:
// FlightAware's gate and terminal joined to the layout here, when answering,
// never stored with it. For
// airport-layout.resolver.ts, departure-gate.resolver.ts and arrival-gate.resolver.ts.

const coordinatesOf = ([longitude, latitude]: LonLat): Coordinates => ({ latitude, longitude });

/** The street side's doors, stations or taxi ranks; none in a layout stored before it had them. */
const placed = <T extends { coordinates: LonLat }>(places: T[] | undefined) =>
  (places ?? []).map((place) => ({ ...place, coordinates: coordinatesOf(place.coordinates) }));

const gateOf = (gate: StoredGate): LayoutGate => ({
  id: gate.id,
  ref: gate.ref,
  terminal: gate.terminal,
  coordinates: coordinatesOf(gate.coordinates),
});

const lineOf = (line: StoredLine): LayoutLine => ({ ...line, ref: line.ref ?? null });

/** A stored layout as the API serves it, with OpenStreetMap's attribution (stands are only for matching). */
export function layoutOf(stored: StoredLayout): AirportLayout {
  const { layout } = stored;
  const withGates = namesWithGates(layout);
  // hasGates: a gate's terminal is the area's name (worked out here, not stored).
  const areaOf = (area: StoredArea): LayoutArea => ({
    ...area,
    hasGates: area.name !== null && withGates.has(area.name),
  });
  return {
    ...ATTRIBUTION,
    dataAsOf: stored.dataAsOf,
    fetchedAt: stored.fetchedAt,
    terminals: layout.terminals.map(areaOf),
    gates: layout.gates.map(gateOf),
    jetBridges: layout.jetBridges.map(lineOf),
    aprons: layout.aprons.map(areaOf),
    runways: layout.runways.map(lineOf),
    taxiways: layout.taxiways.map(lineOf),
    doors: placed(layout.doors),
    stations: placed(layout.stations),
    taxis: placed(layout.taxis),
  };
}

/** What gatePlace says, on Departure and Arrival. */
export const GATE_PLACE = {
  nullable: true,
  description: "Added: where the gate is on the airport's layout. Null when either is unknown.",
};

/** Where an end's gate is on its airport's layout; null when either isn't known. */
export async function gatePlaceOf(
  end: { gate: string | null; airportIcao: string },
  layouts: AirportLayouts,
): Promise<GatePlace | null> {
  if (end.gate === null) {
    return null;
  }
  const stored = await layouts.layout(end.airportIcao);
  const place = stored === null ? null : matchGate(stored.layout, end.gate);
  return place === null
    ? null
    : { ...place, coordinates: coordinatesOf(place.coordinates), match: GateMatch[place.match] };
}

/** What terminalPlace says, on Departure and Arrival. */
export const TERMINAL_PLACE = {
  nullable: true,
  description:
    "Added: the terminal on the airport's layout that the flight's terminal names. Null when either is unknown or nothing matches.",
};

/** The layout's terminal an end's terminal names (or its gate is in); null when none. */
export async function terminalPlaceOf(
  end: { terminal: string | null; gate: string | null; airportIcao: string },
  layouts: AirportLayouts,
): Promise<TerminalPlace | null> {
  const stored = await layouts.layout(end.airportIcao);
  if (stored === null) {
    return null;
  }
  // Only terminals with gates: not cargo, an FBO or a connector.
  const withGates = namesWithGates(stored.layout);
  const names = [...new Set(stored.layout.terminals.flatMap((area) => area.name ?? []))].filter(
    (name) => withGates.has(name),
  );
  const gate = end.gate === null ? null : matchGate(stored.layout, end.gate);
  const place = matchTerminal(names, end.terminal, gate?.terminal ?? null);
  return place === null ? null : { ...place, match: TerminalMatch[place.match] };
}
