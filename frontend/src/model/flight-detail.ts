import type { Tone } from '@/components/board/tone.ts';

import { type FlightLike, flightName, flightStatus } from './flights.ts';
import type { LngLat } from './route-geo.ts';
import { duration } from './text.ts';

// A flight's page (the Flight mock): its header (status, what flies it, how
// far along) and the map's points. Its ends are flight-ends.ts's, what
// happened to it flight-history.ts's. The shapes are the parts of GraphQL's
// Flight these read.

export interface PlaceLike {
  icao: string;
  iata?: string | null;
  name?: string | null;
  city?: string | null;
  /** Null when the server doesn't know where it is (it has only its codes). */
  coordinates: { latitude: number; longitude: number } | null;
}

interface DepartureLike {
  terminal?: string | null;
  gate?: string | null;
  gateWas?: string | null;
  scheduledOut?: string | null;
  estimatedOut?: string | null;
  actualOut?: string | null;
  scheduledOff?: string | null;
  estimatedOff?: string | null;
  actualOff?: string | null;
  timeZone?: string | null;
}

interface ArrivalLike {
  terminal?: string | null;
  gate?: string | null;
  baggage?: string | null;
  scheduledIn?: string | null;
  estimatedIn?: string | null;
  actualIn?: string | null;
  scheduledOn?: string | null;
  estimatedOn?: string | null;
  actualOn?: string | null;
  timeZone?: string | null;
}

export interface FlightDetailLike extends FlightLike {
  airline: { iata?: string | null; icao?: string | null; name?: string | null };
  localDepartureDate: string;
  distanceMiles?: number | null;
  aircraft?: {
    type?: string | null;
    typeCode?: string | null;
    registration?: string | null;
  } | null;
  origin: PlaceLike;
  destination: PlaceLike;
  divertedTo?: PlaceLike | null;
  departure: DepartureLike;
  arrival: ArrivalLike;
  position?: {
    latitude: number;
    longitude: number;
    altitudeFeet?: number | null;
    groundSpeedMph?: number | null;
  } | null;
}

const grouped = new Intl.NumberFormat('en-US');

/** An airport's code: IATA, else ICAO. */
export const placeCode = (place: { iata?: string | null; icao: string }) =>
  place.iata ?? place.icao;

/** Where it lands: where it went when diverted, else where it was going. */
export const landsAt = (flight: Pick<FlightDetailLike, 'phase' | 'destination' | 'divertedTo'>) =>
  flight.phase === 'DIVERTED' && flight.divertedTo !== null && flight.divertedTo !== undefined
    ? flight.divertedTo
    : flight.destination;

/**
 * The header's status: the status tag's words, with how long is left in the
 * air ("IN THE AIR · 3 H 12 MIN LEFT"), or where a diverted flight went.
 */
export function headerStatus(flight: FlightDetailLike, now: Date): { text: string; tone: Tone } {
  const status = flightStatus(flight, now);
  const { arrival } = flight;
  const landing =
    arrival.estimatedOn ?? arrival.estimatedIn ?? arrival.scheduledOn ?? arrival.scheduledIn;
  if (status.tone === 'air' && landing !== null && landing !== undefined) {
    const lands = new Date(landing);
    if (lands > now) {
      return { ...status, text: `${status.text} · ${duration(now, lands).toUpperCase()} LEFT` };
    }
  }
  if (flight.phase === 'DIVERTED' && landsAt(flight) !== flight.destination) {
    return { ...status, text: `DIVERTED TO ${placeCode(landsAt(flight))}` };
  }
  return status;
}

const figure = (value: number | null | undefined, unit: string) =>
  value === null || value === undefined ? undefined : `${grouped.format(value)} ${unit}`;

/**
 * The line under the route: "United 60 · Boeing 787-9 · N26966 · 38,000 ft ·
 * 512 mph", leaving out what isn't known.
 */
export function aboutLine(flight: FlightDetailLike): string {
  const airline = flight.airline.name;
  const name =
    airline === null || airline === undefined ? flightName(flight) : `${airline} ${flight.number}`;
  const { aircraft, position } = flight;
  const parts = [
    name,
    aircraft?.type ?? aircraft?.typeCode,
    aircraft?.registration,
    figure(position?.altitudeFeet, 'ft'),
    figure(position?.groundSpeedMph, 'mph'),
  ];
  return parts.filter((part) => part !== undefined && part !== null && part !== '').join(' · ');
}

/** The progress bar's two ends: "1,642 MI FLOWN" and "924 MI TO GO"; null without a distance. */
export function milesLine(
  flight: Pick<FlightDetailLike, 'distanceMiles'>,
  flown: number,
): { flown: string; toGo: string } | null {
  const miles = flight.distanceMiles;
  if (miles === null || miles === undefined) {
    return null;
  }
  const done = Math.round(miles * Math.min(1, Math.max(0, flown)));
  return {
    flown: `${grouped.format(done)} MI FLOWN`,
    toGo: `${grouped.format(miles - done)} MI TO GO`,
  };
}

/**
 * The map's points: where it leaves, where it lands (or went), and the plane
 * while in the air: where it was last seen, else 'along' (`share` of the way)
 * once it has flown any of it. Null when either end's coordinates aren't
 * known: no map, rather than a route to 0,0.
 */
export function mapPoints(
  flight: FlightDetailLike,
  share: number,
): { from: LngLat; to: LngLat; plane: LngLat | 'along' | null } | null {
  const from = flight.origin.coordinates;
  const to = landsAt(flight).coordinates;
  if (from === null || to === null) {
    return null;
  }
  const inAir = flight.phase === 'DEPARTED' || flight.phase === 'EN_ROUTE';
  const { position } = flight;
  let plane: LngLat | 'along' | null = null;
  if (inAir && position !== null && position !== undefined) {
    plane = [position.longitude, position.latitude];
  } else if (inAir && share > 0) {
    plane = 'along';
  }
  return {
    from: [from.longitude, from.latitude],
    to: [to.longitude, to.latitude],
    plane,
  };
}
