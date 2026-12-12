import type { AirportLayouts, StoredLayout } from '../airport-layouts/airport-layouts.service.js';
import { matchGate } from '../airport-layouts/gates.js';
import {
  ATTRIBUTION,
  type LayoutGate as StoredGate,
  type LonLat,
} from '../airport-layouts/layout.js';
import { type AirportLayout, GateMatch, type GatePlace, type LayoutGate } from './models/layout.js';
import type { Coordinates } from './models/reference.js';

// An airport's layout from OpenStreetMap (src/airport-layouts/) as the
// schema's types, and where an end's gate is on it: FlightAware's gate name
// joined to the layout here, when answering, never stored with it. For
// airport-layout.resolver.ts, departure-gate.resolver.ts and arrival-gate.resolver.ts.

const coordinatesOf = ([longitude, latitude]: LonLat): Coordinates => ({ latitude, longitude });

const gateOf = (gate: StoredGate): LayoutGate => ({
  id: gate.id,
  ref: gate.ref,
  terminal: gate.terminal,
  coordinates: coordinatesOf(gate.coordinates),
});

/** A stored layout as the API serves it, with OpenStreetMap's attribution (stands are only for matching). */
export function layoutOf(stored: StoredLayout): AirportLayout {
  const { layout } = stored;
  return {
    ...ATTRIBUTION,
    dataAsOf: stored.dataAsOf,
    fetchedAt: stored.fetchedAt,
    terminals: layout.terminals,
    gates: layout.gates.map(gateOf),
    jetBridges: layout.jetBridges,
    aprons: layout.aprons,
    runways: layout.runways,
    taxiways: layout.taxiways,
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
