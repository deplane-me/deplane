// The Overview's globe: where its arcs and dots go, and which way it faces.
// The drawing is components/board/globe.tsx's; these are the rules, with
// their tests (globe.spec.ts).

/** A place on the globe: [latitude, longitude] in degrees. */
export type LatLon = [number, number];

/** A tracked flight's route on the globe, and where it is when known. */
export interface GlobeRoute {
  id: string;
  from: LatLon;
  to: LatLon;
  /** Where it was last seen, in the air. */
  at?: LatLon;
  /** In the air: drawn in sky, the rest in ink. */
  flying: boolean;
}

interface Place {
  latitude: number;
  longitude: number;
}

/** An airport: where it is, null when the server doesn't know. */
interface AirportPlace {
  coordinates?: Place | null;
}

/** The parts of a flight the globe reads. */
export interface GlobeFlightLike {
  id: string;
  phase: string;
  origin?: AirportPlace | null;
  destination?: AirportPlace | null;
  position?: Place | null;
}

const FLYING = new Set(['DEPARTED', 'EN_ROUTE']);
const DONE = new Set(['LANDED', 'ARRIVED', 'CANCELLED']);

/**
 * The flights still to fly or flying, as routes: a landed or cancelled one
 * has nothing to show, nor one with an airport whose coordinates the server
 * doesn't know (one it only has the codes of), rather than a route to 0,0.
 */
export function globeRoutes(flights: readonly GlobeFlightLike[]): GlobeRoute[] {
  return flights.flatMap((flight) => {
    const from = flight.origin?.coordinates;
    const to = flight.destination?.coordinates;
    if (DONE.has(flight.phase) || from === null || from === undefined) {
      return [];
    }
    if (to === null || to === undefined) {
      return [];
    }
    const flying = FLYING.has(flight.phase);
    const position = flight.position;
    return [
      {
        id: flight.id,
        from: [from.latitude, from.longitude],
        to: [to.latitude, to.longitude],
        ...(flying && position !== null && position !== undefined
          ? { at: [position.latitude, position.longitude] as LatLon }
          : {}),
        flying,
      },
    ];
  });
}

const RADIANS = Math.PI / 180;

/** The most the globe tilts towards a pole, in radians, so its face stays in view. */
const MAX_TILT = 0.6;

/**
 * The globe's turn (phi, 0 to 2π) and tilt (theta) in radians that put a
 * place in the middle of its face. cobe's phi 0 faces 90°W, so longitude λ
 * faces the viewer at phi = 3π/2 − λ.
 */
export function facing([latitude, longitude]: LatLon): { phi: number; theta: number } {
  const turn = 2 * Math.PI;
  const phi = (((1.5 * Math.PI - longitude * RADIANS) % turn) + turn) % turn;
  return { phi, theta: Math.max(-MAX_TILT, Math.min(MAX_TILT, latitude * RADIANS)) };
}

/**
 * Where the globe looks: the first flying route's position (else its
 * midpoint), else the first route's start, else over the North Atlantic.
 */
export function focusOf(routes: readonly GlobeRoute[]): LatLon {
  const route = routes.find((each) => each.flying) ?? routes[0];
  if (route === undefined) {
    return [30, -40];
  }
  if (route.at !== undefined) {
    return route.at;
  }
  if (!route.flying) {
    return route.from;
  }
  return midpoint(route.from, route.to);
}

/** The great circle's midpoint between two places. */
export function midpoint(a: LatLon, b: LatLon): LatLon {
  const [lat1, lon1] = [a[0] * RADIANS, a[1] * RADIANS];
  const [lat2, lon2] = [b[0] * RADIANS, b[1] * RADIANS];
  const bx = Math.cos(lat2) * Math.cos(lon2 - lon1);
  const by = Math.cos(lat2) * Math.sin(lon2 - lon1);
  const lat = Math.atan2(
    Math.sin(lat1) + Math.sin(lat2),
    Math.sqrt((Math.cos(lat1) + bx) ** 2 + by ** 2),
  );
  const lon = lon1 + Math.atan2(by, Math.cos(lat1) + bx);
  const degrees = (((lon / RADIANS + 540) % 360) + 360) % 360;
  return [lat / RADIANS, degrees - 180];
}

/** Whether the globe is drawn: WebGL there and motion allowed; else the still gradient. */
export const drawsGlobe = (support: { webgl: boolean; reducedMotion: boolean }): boolean =>
  support.webgl && !support.reducedMotion;
