import type { Spot } from './elements.js';
import { distanceTo, metresBetween, within } from './geometry.js';
import type { Layout, LayoutDoor, LayoutPlace, LayoutStation, LonLat } from './layout.js';

// The street side of an airport's layout: the doors into its terminals from
// the road, and the stations and taxi ranks by them, so the app can say how
// far a gate is from the way in. OpenStreetMap doesn't say which side of
// security a door or a station is on, so that's worked out from what's round
// it, the same at every airport, and one it can't tell is left out
// (docs/airport-layouts.md, "The street side"). Pure (street.spec.ts).

/** A door on a terminal's outline, or this near it, in metres. */
const DOOR_METRES = 20;
/** A door this near an apron opens on it, in metres. */
const APRON_METRES = 15;
/** A door this near a gate or jet bridge is for boarding, in metres. */
const GATE_METRES = 40;
/** The furthest a station or a taxi rank is from the terminal it's for, in metres. */
const BESIDE_METRES = 300;

/** `access` values that keep passengers out. */
const CLOSED = new Set([
  'no',
  'private',
  'employees',
  'delivery',
  'emergency',
  'permit',
  'agricultural',
]);

/** What the street side is worked out against: the layout normalized so far. */
export type Airside = Pick<Layout, 'terminals' | 'gates' | 'jetBridges' | 'aprons'>;

export interface Street {
  doors: LayoutDoor[];
  stations: LayoutStation[];
  taxis: LayoutPlace[];
}

const tagOf = (spot: Spot, tag: string): string | null => spot.element.tags?.[tag] ?? null;

const open = (spot: Spot): boolean => !CLOSED.has(tagOf(spot, 'access') ?? '');

/** Metres from a point to an area: 0 inside it. */
const metresTo = (point: LonLat, rings: LonLat[][]): number => {
  const outline = rings[0] ?? [];
  return within(point, outline) ? 0 : distanceTo(point, outline);
};

/** The terminals (by name) a point is within `metres` of, nearest first. */
function near(point: LonLat, terminals: Layout['terminals'], metres: number) {
  return terminals
    .map((area) => ({ name: area.name, metres: metresTo(point, area.rings) }))
    .filter((each) => each.metres <= metres)
    .toSorted((a, b) => a.metres - b.metres);
}

/** Whether a door opens on the airside: on an apron, or by a gate or jet bridge. */
const airside = (point: LonLat, { gates, jetBridges, aprons }: Airside): boolean =>
  aprons.some((apron) => metresTo(point, apron.rings) < APRON_METRES) ||
  gates.some((gate) => metresBetween(point, gate.coordinates) < GATE_METRES) ||
  jetBridges.some((bridge) => distanceTo(point, bridge.points) < GATE_METRES);

/**
 * The doors from the street: `entrance` = yes or main, on a terminal, not a
 * loading dock, a station's own way in or closed to passengers, and not on
 * the airside.
 */
function doorsOf(spots: Spot[], layout: Airside): LayoutDoor[] {
  return spots
    .filter(
      (spot) =>
        /^(?:yes|main)$/u.test(tagOf(spot, 'entrance') ?? '') &&
        tagOf(spot, 'amenity') !== 'loading_dock' &&
        tagOf(spot, 'network') === null &&
        open(spot),
    )
    .flatMap(({ id, coordinates }) => {
      const [terminal] = near(coordinates, layout.terminals, DOOR_METRES);
      return terminal === undefined || airside(coordinates, layout)
        ? []
        : [{ id, terminal: terminal.name, coordinates }];
    });
}

/**
 * The stations on the way to the airport: the nearest of each `network` to
 * each terminal, within 300 m, so a car park's stop on the same
 * line isn't one. A station with no `network` is left out: those are mostly
 * the trains between an airport's gates, past security.
 */
function stationsOf(spots: Spot[], terminals: Layout['terminals']): LayoutStation[] {
  const best = new Map<string, { station: LayoutStation; metres: number }>();
  for (const spot of spots) {
    const network = tagOf(spot, 'network');
    if (
      network !== null &&
      /^(?:station|halt|tram_stop)$/u.test(tagOf(spot, 'railway') ?? '') &&
      open(spot)
    ) {
      const { id, coordinates } = spot;
      const station = { id, name: tagOf(spot, 'name'), network, coordinates };
      for (const { name, metres } of near(coordinates, terminals, BESIDE_METRES)) {
        const key = JSON.stringify([name, network]);
        if (metres < (best.get(key)?.metres ?? Number.POSITIVE_INFINITY)) {
          best.set(key, { station, metres });
        }
      }
    }
  }
  const stations = [...best.values()].map(({ station }) => station);
  return stations.filter((one, index) => stations.findIndex(({ id }) => id === one.id) === index);
}

/**
 * The street side, from the elements at a point and the rest of the layout:
 * of the terminals with gates, or where none of those has a door, of the
 * buildings that have (Denver's gates are all in concourses out on the
 * airfield, and its doors in a terminal with none).
 */
export function streetOf(spots: Spot[], layout: Airside): Street {
  const withGates = new Set(layout.gates.flatMap((gate) => gate.terminal ?? []));
  const gated = layout.terminals.filter((area) => area.name !== null && withGates.has(area.name));
  const all = doorsOf(spots, layout);
  const theirs = all.filter((door) => door.terminal !== null && withGates.has(door.terminal));
  const instead = theirs.length === 0 && all.length > 0;
  const terminals = instead
    ? layout.terminals.filter((area) => all.some((door) => door.terminal === area.name))
    : gated;
  return {
    doors: instead ? all : theirs,
    stations: stationsOf(spots, terminals),
    taxis: spots
      .filter(
        (spot) =>
          tagOf(spot, 'amenity') === 'taxi' &&
          open(spot) &&
          near(spot.coordinates, terminals, BESIDE_METRES).length > 0,
      )
      .map((spot) => ({ id: spot.id, name: tagOf(spot, 'name'), coordinates: spot.coordinates })),
  };
}
