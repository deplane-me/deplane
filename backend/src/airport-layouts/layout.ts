// An airport's layout as it's stored (airport_layouts.layout) and served
// (graphql/models/layout.ts): OpenStreetMap's terminals, gates and the rest
// of its airside, reshaped by normalize.ts. Every point is [longitude,
// latitude], to 6 decimals. `id` is the OpenStreetMap element: `way/284907685`,
// `node/123`, `relation/9`.

/** [longitude, latitude]. */
export type LonLat = [number, number];

/** A polygon's rings: the first the outline, any others holes. */
export interface LayoutArea {
  id: string;
  name: string | null;
  rings: LonLat[][];
}

export interface LayoutLine {
  id: string;
  points: LonLat[];
  /** OpenStreetMap's `width`, in metres, when it's tagged. */
  widthMeters: number | null;
}

export interface LayoutGate {
  id: string;
  /** Normalized (gates.ts's normalizeRef): B24, 31A,B,C,D. */
  ref: string;
  /** The name of the terminal it's in, or the nearest within 150 m; else null. */
  terminal: string | null;
  coordinates: LonLat;
}

/** A parking stand: only for matching a gate name no gate has (gates.ts), not drawn. */
type LayoutStand = LayoutGate;

export interface Layout {
  terminals: LayoutArea[];
  gates: LayoutGate[];
  stands: LayoutStand[];
  jetBridges: LayoutLine[];
  aprons: LayoutArea[];
  runways: LayoutLine[];
  taxiways: LayoutLine[];
}

/** What every place a layout is drawn shows (ODbL 1.0's attribution), and where it links. */
export const ATTRIBUTION = {
  attribution: '© OpenStreetMap contributors',
  attributionUrl: 'https://www.openstreetmap.org/copyright',
  license: 'ODbL-1.0',
} as const;
