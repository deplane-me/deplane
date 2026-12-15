import { normalizeRef } from './gates.js';
import {
  areaOf,
  centreOf,
  distanceTo,
  gapBetween,
  isClosed,
  metresBetween,
  ringWithin,
  sharedEdge,
  stitch,
  within,
} from './geometry.js';
import type { Layout, LayoutArea, LayoutGate, LayoutLine, LonLat } from './layout.js';
import type { OverpassElement, OverpassJson } from './overpass.js';

// Overpass's answer for an airport (overpass.ts) as the layout Deplane
// keeps and serves: a pure function of OpenStreetMap's data, with no hand
// corrections, so this code is how the stored layout is made from it (the
// ODbL's share-alike: NOTICE.md, docs/airport-layouts.md). A wrong gate is
// fixed in OpenStreetMap. Tested on made-up layouts (normalize.spec.ts).

/** A gate outside every terminal is put in the nearest one this near, in metres. */
const NEAREST_TERMINAL_METRES = 150;

/** An unnamed terminal this near a named one is part of it (nameUnnamed), in metres. */
const TOUCHING_TERMINAL_METRES = 10;

type Aeroway =
  | 'terminal'
  | 'gate'
  | 'parking_position'
  | 'jet_bridge'
  | 'apron'
  | 'runway'
  | 'taxiway';

const round = (value: number): number => Math.round(value * 1e6) / 1e6;
const lonLat = (point: { lat: number; lon: number }): LonLat => [
  round(point.lon),
  round(point.lat),
];

const idOf = (element: OverpassElement): string => `${element.type}/${String(element.id)}`;

const tagOf = (element: OverpassElement, tag: string): string | undefined => element.tags?.[tag];

const pointsOf = (geometry: ({ lat: number; lon: number } | null)[] | undefined): LonLat[] =>
  (geometry ?? []).flatMap((point) => (point === null ? [] : [lonLat(point)]));

/** A feature's polygons, each its outline then its holes: a closed way's one, or a multipolygon's. */
function polygonsOf(element: OverpassElement): LonLat[][][] {
  if (element.type === 'way') {
    const ring = pointsOf(element.geometry);
    return isClosed(ring) ? [[ring]] : [];
  }
  if (element.type !== 'relation') {
    return [];
  }
  const members = (role: (name: string) => boolean) =>
    element.members
      .filter((member) => member.type === 'way' && role(member.role))
      .map((member) => pointsOf(member.geometry));
  const outlines = stitch(members((role) => role === 'outer' || role === ''));
  const holes = stitch(members((role) => role === 'inner'));
  return outlines.map((outline) => [
    outline,
    ...holes.filter((hole) => hole[0] !== undefined && within(hole[0], outline)),
  ]);
}

interface Terminal {
  element: OverpassElement;
  polygons: LonLat[][][];
  area: number;
  /** As tagged, or a touching terminal's (nameUnnamed). */
  name: string | null;
}

/**
 * The terminals, less any whose every outline lies wholly inside another
 * kept terminal's: the same building mapped twice (JFK's Terminal 8 is a
 * multipolygon and its outlines as ways too). The biggest are kept first;
 * of two the same, the relation, then the lower id.
 */
function terminalsOf(elements: OverpassElement[]): Terminal[] {
  const all = elements
    .map((element) => {
      const polygons = polygonsOf(element);
      const area = polygons.reduce((sum, [outline]) => sum + areaOf(outline ?? []), 0);
      return { element, polygons, area, name: tagOf(element, 'name') ?? null };
    })
    .filter((terminal) => terminal.polygons.length > 0);
  const rank = (terminal: Terminal) => (terminal.element.type === 'relation' ? 0 : 1);
  const kept: Terminal[] = [];
  for (const terminal of all.toSorted(
    (a, b) => b.area - a.area || rank(a) - rank(b) || a.element.id - b.element.id,
  )) {
    const inside = kept.some((other) =>
      terminal.polygons.every(([outline]) =>
        other.polygons.some(([around]) => ringWithin(outline ?? [], around ?? [])),
      ),
    );
    if (!inside) {
      kept.push(terminal);
    }
  }
  return all.filter((terminal) => kept.includes(terminal));
}

const outlinesOf = (terminal: Terminal): LonLat[][] =>
  terminal.polygons.map(([outline]) => outline ?? []);

/** Metres between two terminals' nearest outlines: 0 when they touch or overlap. */
const gapOf = (a: Terminal, b: Terminal): number =>
  Math.min(...outlinesOf(a).flatMap((one) => outlinesOf(b).map((other) => gapBetween(one, other))));

/** Metres of `a`'s outlines along (or inside) `b`'s. */
const sharedOf = (a: Terminal, b: Terminal): number =>
  outlinesOf(a).reduce(
    (sum, one) =>
      sum +
      outlinesOf(b).reduce(
        (each, other) => each + sharedEdge(one, other, TOUCHING_TERMINAL_METRES),
        0,
      ),
    0,
  );

const centreOfTerminal = (terminal: Terminal): LonLat => centreOf(outlinesOf(terminal).flat());

/**
 * Names unnamed terminals after the named one they touch (overlap, share an
 * edge or corner, or come within 10 m of): a terminal's piers or wings
 * mapped as outlines of their own, untagged (Melbourne's international
 * piers, beside T2), so their gates are the terminal's. Round by round, so a
 * pier touching only a pier that took a name takes it too, and a nearer
 * name wins over one further along a chain. Touching several: the one it
 * shares the most edge with, then the nearest centre, then the lower id.
 */
function nameUnnamed(terminals: Terminal[]): void {
  for (let named = true; named;) {
    const before = new Map(terminals.map((terminal) => [terminal, terminal.name]));
    named = false;
    for (const terminal of terminals.filter((each) => before.get(each) === null)) {
      const centre = centreOfTerminal(terminal);
      const [best] = terminals
        .filter(
          (other) =>
            before.get(other) !== null && gapOf(terminal, other) <= TOUCHING_TERMINAL_METRES,
        )
        .map((other) => ({
          other,
          shared: Math.round(sharedOf(terminal, other)),
          metres: Math.round(metresBetween(centre, centreOfTerminal(other))),
        }))
        .toSorted(
          (a, b) =>
            b.shared - a.shared || a.metres - b.metres || a.other.element.id - b.other.element.id,
        );
      if (best !== undefined) {
        terminal.name = before.get(best.other) ?? null;
        named = true;
      }
    }
  }
}

/** One area per polygon (a multipolygon of several outlines is several, with its id). */
const areasOf = (
  element: OverpassElement,
  polygons: LonLat[][][],
  name: string | null = tagOf(element, 'name') ?? null,
): LayoutArea[] => polygons.map((rings) => ({ id: idOf(element), name, rings }));

/** The terminal a point is in, or the nearest within 150 m; else null. */
function terminalAt(point: LonLat, terminals: Terminal[]): string | null {
  const around = terminals.find((terminal) =>
    terminal.polygons.some(([outline]) => within(point, outline ?? [])),
  );
  if (around !== undefined) {
    return around.name;
  }
  let nearest: { terminal: Terminal; metres: number } | undefined;
  for (const terminal of terminals) {
    for (const [outline] of terminal.polygons) {
      const metres = distanceTo(point, outline ?? []);
      if (metres <= NEAREST_TERMINAL_METRES && (nearest === undefined || metres < nearest.metres)) {
        nearest = { terminal, metres };
      }
    }
  }
  return nearest === undefined ? null : nearest.terminal.name;
}

/** Where a gate or stand is: a node's point, or a way's first. */
function pointOf(element: OverpassElement): LonLat | undefined {
  if (element.type === 'node') {
    return lonLat(element);
  }
  return element.type === 'way' ? pointsOf(element.geometry)[0] : undefined;
}

/** Gates (or stands) with a ref, one per ref: the lowest id's. */
function placesOf(elements: OverpassElement[], terminals: Terminal[]): LayoutGate[] {
  const byRef = new Map<string, LayoutGate>();
  for (const element of elements.toSorted((a, b) => a.id - b.id)) {
    const ref = normalizeRef(tagOf(element, 'ref') ?? '');
    const coordinates = pointOf(element);
    if (ref !== '' && coordinates !== undefined && !byRef.has(ref)) {
      byRef.set(ref, {
        id: idOf(element),
        ref,
        terminal: terminalAt(coordinates, terminals),
        coordinates,
      });
    }
  }
  return [...byRef.values()];
}

/** OpenStreetMap's `width` in metres: a number, with or without " m"; anything else (feet) isn't used. */
export function widthOf(value: string | undefined): number | null {
  const metres = /^\s*(?<number>\d+(?:\.\d+)?)\s*(?:m)?\s*$/u.exec(value ?? '')?.groups?.['number'];
  return metres === undefined ? null : Number(metres);
}

const linesOf = (elements: OverpassElement[]): LayoutLine[] =>
  elements.flatMap((element) => {
    const points = element.type === 'way' ? pointsOf(element.geometry) : [];
    return points.length < 2
      ? []
      : [{ id: idOf(element), points, widthMeters: widthOf(tagOf(element, 'width')) }];
  });

/** The newest edit among the features used, from `out meta`; null when none says. */
function newestEdit(elements: OverpassElement[]): Date | null {
  const times = elements
    .map((element) => Date.parse(element.timestamp ?? ''))
    .filter((time) => !Number.isNaN(time));
  return times.length === 0 ? null : new Date(Math.max(...times));
}

/** The airport's layout from Overpass's answer, and the newest OpenStreetMap edit in it. */
export function normalizeLayout(answer: OverpassJson): { layout: Layout; dataAsOf: Date | null } {
  const of = (aeroway: Aeroway) =>
    answer.elements.filter((element) => tagOf(element, 'aeroway') === aeroway);
  const terminals = terminalsOf(of('terminal').filter((element) => element.type !== 'node'));
  nameUnnamed(terminals);
  const gates = placesOf(
    of('gate').filter((element) => element.type === 'node'),
    terminals,
  );
  const stands = placesOf(of('parking_position'), terminals);
  const aprons = of('apron').flatMap((element) => areasOf(element, polygonsOf(element)));
  const layout: Layout = {
    terminals: terminals.flatMap((terminal) =>
      areasOf(terminal.element, terminal.polygons, terminal.name),
    ),
    gates,
    stands,
    jetBridges: linesOf(of('jet_bridge')),
    aprons,
    runways: linesOf(of('runway')),
    taxiways: linesOf(of('taxiway')),
  };
  const used = new Set([
    ...terminals.map((terminal) => idOf(terminal.element)),
    ...[
      ...gates,
      ...stands,
      ...aprons,
      ...layout.jetBridges,
      ...layout.runways,
      ...layout.taxiways,
    ].map((feature) => feature.id),
  ]);
  return {
    layout,
    dataAsOf: newestEdit(answer.elements.filter((element) => used.has(idOf(element)))),
  };
}
