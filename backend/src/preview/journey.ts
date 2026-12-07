import { badInput } from '../errors.js';
import { flightId } from '../flights/flight-id.js';
import { flightsOn } from '../providers/fake/catalog.js';
import { fakeAirport, type Template } from '../providers/fake/templates.js';
import { addDays, minutes } from '../time.js';

// startMockJourney in a sandbox (controls.service.ts): a sandbox's flights are
// the fake provider's (providers/fake/), whose timetable is the same every
// day, so the journey is one of those: the next one flying the scenario
// asked (on the route asked, if one does), with the sandbox's clock then
// jumped to `leadMinutes` before it leaves.

/** The scenarios a sandbox's journey can fly: the fake's, by the mock's names. */
export const SANDBOX_SCENARIOS: Readonly<Record<string, Template['scenario']>> = {
  'on-time': 'normal',
  delayed: 'delayed',
  cancelled: 'cancelled',
  diverted: 'diverted',
};

/** The most a journey's flight can be made ahead of now: a day. */
const MOST_LEAD_MINUTES = 24 * 60;

export interface JourneyAsk {
  scenario: string;
  /** IATA codes, as startMockJourney takes them. */
  origin: string;
  destination: string;
  leadMinutes: number;
}

export interface SandboxJourney {
  /** The fake flight to save, by its id. */
  flightId: string;
  /** Where the sandbox's clock jumps to: `leadMinutes` before the flight's scheduled departure, never before now. */
  startAt: Date;
}

const iataOf = (icao: string): string => fakeAirport(icao).iata;

/** The journey a sandbox flies from `now`; BAD_INPUT for a scenario the fake doesn't fly or a lead out of range. */
export function sandboxJourney(now: Date, ask: JourneyAsk): SandboxJourney {
  const kind = SANDBOX_SCENARIOS[ask.scenario];
  if (kind === undefined) {
    throw badInput(
      `In a sandbox a journey can be ${Object.keys(SANDBOX_SCENARIOS).join(', ')}; not “${ask.scenario.slice(0, 40)}”.`,
    );
  }
  const { leadMinutes } = ask;
  if (!Number.isInteger(leadMinutes) || leadMinutes < 0 || leadMinutes > MOST_LEAD_MINUTES) {
    throw badInput(`leadMinutes: 0 to ${String(MOST_LEAD_MINUTES)}`);
  }
  const lead = minutes(ask.leadMinutes);
  const today = now.toISOString().slice(0, 10);
  const flights = [-1, 0, 1, 2]
    .flatMap((offset) => flightsOn(addDays(today, offset)))
    .filter(
      (flight) =>
        flight.template.scenario === kind && flight.scheduled.out.getTime() - lead >= now.getTime(),
    )
    .toSorted((a, b) => a.scheduled.out.getTime() - b.scheduled.out.getTime());
  const onRoute = flights.find(
    (flight) =>
      iataOf(flight.template.origin) === ask.origin.toUpperCase() &&
      iataOf(flight.template.destination) === ask.destination.toUpperCase(),
  );
  // The fake flies each of its scenarios every day: there's always one within two days.
  const flight = onRoute ?? flights[0];
  if (flight === undefined) {
    throw new Error(`The fake timetable has no ${kind} flight in the next two days`);
  }
  const { template } = flight;
  return {
    flightId: flightId({
      airlineIcao: template.airline,
      flightNumber: template.number,
      originIcao: template.origin,
      localDepartureDate: flight.localDate,
    }),
    startAt: new Date(flight.scheduled.out.getTime() - lead),
  };
}
