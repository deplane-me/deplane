import { z } from 'zod';

// Overpass, OpenStreetMap's query API: the one request for an airport's
// layout (airport-layouts.service.ts), and its answer read before anything
// uses it (normalize.ts). The fetch it's given never reaches Overpass under
// tests (guard.ts).

/** What a layout is made of: OpenStreetMap's aeroway values. */
const AEROWAYS = [
  'terminal',
  'gate',
  'parking_position',
  'jet_bridge',
  'apron',
  'runway',
  'taxiway',
];

/** How long Overpass may take, on its side (`[timeout:]`) and on ours. */
const TIMEOUT_SECONDS = 180;

/**
 * The query: every feature of the layout's kinds inside the aerodrome
 * tagged with the airport's ICAO code, and by its terminals the doors,
 * stations and taxi ranks (street.ts), with each one's geometry and
 * metadata (its last edit's time, for `data_as_of`).
 */
export function overpassQuery(icao: string): string {
  return [
    `[out:json][timeout:${String(TIMEOUT_SECONDS)}];`,
    `area["aeroway"="aerodrome"]["icao"="${icao.replaceAll(/[^A-Z0-9]/gu, '')}"]->.airport;`,
    `nwr["aeroway"~"^(${AEROWAYS.join('|')})$"](area.airport)->.layout;`,
    'wr.layout["aeroway"="terminal"]->.terminals;',
    '(',
    '  .layout;',
    '  node["entrance"~"^(yes|main)$"](around.terminals:20);',
    '  nwr["railway"~"^(station|halt|tram_stop)$"](around.terminals:300);',
    '  nwr["amenity"="taxi"](around.terminals:300);',
    ');',
    'out geom meta;',
  ].join('\n');
}

const Tags = z.record(z.string(), z.string()).optional();
const Point = z.object({ lat: z.number(), lon: z.number() });
// `out geom` gives a way's points, null where one is outside a bounding box (none is asked for).
const Geometry = z.array(Point.nullable()).optional();

const Node = z.object({
  type: z.literal('node'),
  id: z.number(),
  lat: z.number(),
  lon: z.number(),
  timestamp: z.string().optional(),
  tags: Tags,
});
const Way = z.object({
  type: z.literal('way'),
  id: z.number(),
  geometry: Geometry,
  timestamp: z.string().optional(),
  tags: Tags,
});
const Relation = z.object({
  type: z.literal('relation'),
  id: z.number(),
  members: z.array(
    z.object({ type: z.string(), ref: z.number(), role: z.string(), geometry: Geometry }),
  ),
  timestamp: z.string().optional(),
  tags: Tags,
});

/** Overpass's JSON answer, as much of it as a layout reads. */
export const OverpassAnswer = z.object({
  elements: z.array(z.discriminatedUnion('type', [Node, Way, Relation])),
  /** Set when Overpass gave up part way (a timeout, out of memory): the answer is incomplete. */
  remark: z.string().optional(),
});

export type OverpassJson = z.infer<typeof OverpassAnswer>;
export type OverpassElement = OverpassJson['elements'][number];

/** `fetch`, or a test's stand-in. */
export type Fetcher = (url: string, init: RequestInit) => Promise<Response>;

/** Where to ask and how this server names itself. */
export interface OverpassRequest {
  url: string;
  /** Deplane's release: `Deplane/<version> (+https://deplane.me)`. */
  version: string;
}

/**
 * The airport's features from Overpass, read; throws on anything else (the
 * job tries again later, and the stored layout stays).
 */
export async function fetchFeatures(
  fetcher: Fetcher,
  request: OverpassRequest,
  icao: string,
): Promise<OverpassJson> {
  const response = await fetcher(request.url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'User-Agent': `Deplane/${request.version} (+https://deplane.me)`,
    },
    body: new URLSearchParams({ data: overpassQuery(icao) }).toString(),
    signal: AbortSignal.timeout(TIMEOUT_SECONDS * 1000),
  });
  if (!response.ok) {
    throw new Error(`Overpass answered ${String(response.status)} for ${icao}`);
  }
  const answer = OverpassAnswer.parse(await response.json());
  if (answer.remark !== undefined && /error/iu.test(answer.remark)) {
    throw new Error(`Overpass gave up on ${icao}: ${answer.remark}`);
  }
  if (answer.elements.length === 0) {
    throw new Error(`Overpass has nothing for ${icao}: no aerodrome with that icao tag?`);
  }
  return answer;
}
