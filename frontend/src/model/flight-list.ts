import { type FlightLike, flightName, routeText } from './flights.ts';
import { clockTime } from './text.ts';

// The Flights page's words: each row's time on the right, the date that
// tells two rows of one number apart, and the add form's search. A row's
// name, route, status and next poll are flights.ts's.

/** A flight with both ends' times, as the Flights page asks for it. */
export interface ListedFlightLike extends FlightLike {
  localDepartureDate: string;
  departure?: FlightLike['departure'] & {
    actualOut?: string | null;
    scheduledOff?: string | null;
  };
  arrival?: {
    scheduledIn?: string | null;
    estimatedIn?: string | null;
    actualIn?: string | null;
    scheduledOn?: string | null;
    estimatedOn?: string | null;
    actualOn?: string | null;
    timeZone?: string | null;
  } | null;
}

const first = (...times: (string | null | undefined)[]): Date | null => {
  const time = times.find((each) => each !== null && each !== undefined);
  return time === undefined || time === null ? null : new Date(time);
};

const zoneOf = (zone: string | null | undefined) => zone ?? undefined;

/**
 * The row's time: "lands 11:42 AM" in the air (where it lands), "landed
 * 8:58 AM" once down, "left 7:06 AM" between the gate and the air, else
 * "dep 2:05 PM" (where it leaves); "" with no times at all.
 */
export function rowTime(flight: ListedFlightLike): string {
  const { departure, arrival } = flight;
  const arrivalZone = zoneOf(arrival?.timeZone);
  const departureZone = zoneOf(departure?.timeZone);
  switch (flight.phase) {
    case 'LANDED':
    case 'ARRIVED': {
      const at = first(arrival?.actualIn, arrival?.actualOn, arrival?.estimatedIn);
      return at === null ? 'landed' : `landed ${clockTime(at, arrivalZone)}`;
    }
    case 'EN_ROUTE':
    case 'DIVERTED': {
      const at = first(
        arrival?.estimatedIn,
        arrival?.estimatedOn,
        arrival?.scheduledIn,
        arrival?.scheduledOn,
      );
      if (at !== null) {
        return `lands ${clockTime(at, arrivalZone)}`;
      }
      break;
    }
    case 'DEPARTED': {
      const at = first(departure?.actualOut);
      if (at !== null) {
        return `left ${clockTime(at, departureZone)}`;
      }
      break;
    }
    default:
  }
  const leaves = first(departure?.estimatedOut, departure?.scheduledOut, departure?.scheduledOff);
  return leaves === null ? '' : `dep ${clockTime(leaves, departureZone)}`;
}

/** "Sat 28 Nov": a local date (YYYY-MM-DD), as a row's or a header's day. */
export function dayOf(localDate: string): string {
  const date = new Date(`${localDate}T12:00:00Z`);
  return new Intl.DateTimeFormat('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  })
    .format(date)
    .replaceAll(',', '');
}

/**
 * The day each flight leaves ("Sat 28 Nov"), by id, for those another listed
 * flight shares a number and route with, as two days' QF 3 would: without it
 * their rows read the same. The rest aren't in the map.
 */
export function clashingDays(flights: readonly ListedFlightLike[]): Map<string, string> {
  const key = (flight: ListedFlightLike) => `${flightName(flight)} ${routeText(flight)}`;
  const counts = new Map<string, number>();
  for (const flight of flights) {
    counts.set(key(flight), (counts.get(key(flight)) ?? 0) + 1);
  }
  return new Map(
    flights
      .filter((flight) => (counts.get(key(flight)) ?? 0) > 1)
      .map((flight) => [flight.id, dayOf(flight.localDepartureDate)]),
  );
}
