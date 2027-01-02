import { addDays, days, windowOverlaps } from '../../time.js';
import type { Observed } from '../observation.js';
import type {
  AirlineInfo,
  AirportInfo,
  CallContext,
  FlightProvider,
  LegRef,
  Position,
} from '../provider.js';
import type { CallAbout, CallLedger } from '../usage/ledger.js';
import type { Endpoint } from '../usage/prices.js';
import {
  type FakeFlight,
  flightsAround,
  flightsOn,
  observe,
  taxiingOf,
  timetableOf,
} from './catalog.js';
import { synthesized, synthesizedById, synthesizedFlying } from './synthesized.js';
import { FAKE_AIRPORTS, ident } from './templates.js';

/**
 * Made-up flights (catalog.ts, and any other number: synthesized.ts), driven by the clock, for running and testing
 * everything without a key. It answers through the ledger as AeroAPI would,
 * endpoint by endpoint at AeroAPI's prices, so the budget, the rate limit and
 * the usage page work the same; what it "spends" is only counted.
 */
export class FakeProvider implements FlightProvider {
  readonly name = 'fake' as const;

  constructor(
    private readonly ledger: CallLedger,
    private readonly now: () => Date,
  ) {}

  private call<T>(
    endpoint: Endpoint,
    context: CallContext,
    about: CallAbout,
    answer: () => T,
    pagesOf: (value: T) => number = () => 1,
    maxPages = 1,
  ): Promise<T> {
    return this.ledger.call({ provider: 'fake', endpoint, maxPages, context, about }, () => {
      const value = answer();
      // Its answer is what it made up: the audit trail keeps it as the body.
      return Promise.resolve({ value, pages: Math.min(maxPages, pagesOf(value)), body: value });
    });
  }

  private observed(flights: FakeFlight[]): Observed[] {
    const now = this.now();
    return flights.map((flight) => ({
      observation: observe(flight, now),
      raw: { fake: flight.externalId },
    }));
  }

  // As AeroAPI's adapter decides: /flights about 10 days back and 2 ahead,
  // the timetable 90 back and a year ahead, by instants.
  coversLive(localDate: string): boolean {
    return windowOverlaps(localDate, this.now(), days(10), days(2));
  }

  byNumber(airlineIcao: string, flightNumber: string, localDate: string, context: CallContext) {
    if (!windowOverlaps(localDate, this.now(), days(90), days(365))) {
      return Promise.resolve([]);
    }
    const wanted = `${airlineIcao}${flightNumber}`;
    return this.call(
      this.coversLive(localDate) ? '/flights/{ident}' : '/schedules/{date_start}/{date_end}',
      context,
      { ident: wanted },
      () => {
        const found = flightsOn(localDate).filter(
          (flight) =>
            ident(flight.template) === wanted ||
            (flight.template.codeshares ?? []).includes(wanted),
        );
        // No template flies it: one made up from it (synthesized.ts), for a seeded airline.
        const made =
          found.length > 0 ? undefined : synthesized(airlineIcao, flightNumber, localDate);
        return this.observed(made === undefined ? found : [made]);
      },
    );
  }

  byRoute(
    route: {
      originIcao: string;
      destinationIcao: string | null;
      localDate: string;
    },
    context: CallContext,
  ) {
    const maxPages = route.destinationIcao === null ? 3 : 2;
    // The timetable, as AeroAPI's /schedules is: scheduled times and type,
    // never a flight's state, however near the day.
    return this.call(
      '/schedules/{date_start}/{date_end}',
      context,
      { airportIcao: route.originIcao },
      () =>
        flightsOn(route.localDate)
          .filter(
            (flight) =>
              flight.template.origin === route.originIcao &&
              (route.destinationIcao === null ||
                flight.template.destination === route.destinationIcao),
          )
          .map((flight) => ({
            observation: timetableOf(flight),
            raw: { fake: flight.externalId, timetable: true },
          }))
          .slice(0, maxPages * 15),
      (found) => Math.max(1, Math.ceil(found.length / 15)),
      maxPages,
    );
  }

  async leg(ref: LegRef, context: CallContext): Promise<Observed[]> {
    if (ref.externalId !== null) {
      const found = await this.byExternalId(ref.externalId, context);
      if (found.length > 0) {
        return found;
      }
    }
    return this.byNumber(ref.airlineIcao, ref.flightNumber, ref.localDepartureDate, context);
  }

  byExternalId(externalId: string, context: CallContext): Promise<Observed[]> {
    return this.call('/flights/{ident}', context, { ident: externalId }, () => {
      const found = flightsAround(this.now()).filter((flight) => flight.externalId === externalId);
      if (found.length > 0) {
        return this.observed(found);
      }
      // A made-up one (synthesized.ts), as far back and ahead as live data reaches.
      const made = synthesizedById(externalId);
      return this.observed(made !== undefined && this.coversLive(made.localDate) ? [made] : []);
    });
  }

  /** Where it has been seen taxiing by now (taxi.ts): out, then in, where it really lands. */
  groundTrack(externalId: string, context: CallContext): Promise<Position[]> {
    return this.call('/flights/{id}/track', context, { ident: externalId }, () => {
      const flight =
        flightsAround(this.now()).find((item) => item.externalId === externalId) ??
        synthesizedById(externalId);
      return flight === undefined ? [] : taxiingOf(flight, this.now());
    });
  }

  /**
   * A number's made-up legs that left between two past instants: its
   * template flies every day from the same terminals, so its recent days
   * show the terminal it usually uses. One page, as AeroAPI's adapter asks.
   */
  recentByNumber(
    airlineIcao: string,
    flightNumber: string,
    from: Date,
    to: Date,
    context: CallContext,
  ) {
    const wanted = `${airlineIcao}${flightNumber}`;
    return this.call('/flights/{ident}', context, { ident: wanted }, () => {
      const end = Math.min(to.getTime(), this.now().getTime());
      const first = from.toISOString().slice(0, 10);
      const span = Math.min(11, Math.ceil((end - from.getTime()) / days(1)) + 1);
      const flights = Array.from({ length: span + 1 }, (_, offset) =>
        flightsOn(addDays(first, offset)),
      )
        .flat()
        .filter(
          (flight) =>
            ident(flight.template) === wanted &&
            flight.scheduled.out >= from &&
            flight.scheduled.out.getTime() <= end,
        );
      return this.observed(flights.slice(-15));
    });
  }

  aircraftLegs(registration: string, from: Date, to: Date, context: CallContext) {
    return this.call('/flights/{ident}', context, { ident: registration }, () => {
      // The made-up flights' local dates from a day before `from` to a day after `to`, at most a fortnight.
      const first = addDays(from.toISOString().slice(0, 10), -1);
      const span = Math.min(14, Math.ceil((to.getTime() - from.getTime()) / days(1)) + 2);
      const made = Array.from({ length: span + 1 }, (_, offset) =>
        synthesizedFlying(registration, addDays(first, offset)),
      ).flat();
      return this.observed(
        [...flightsAround(from), ...made].filter(
          (flight) =>
            flight.template.registration === registration &&
            flight.scheduled.out >= from &&
            flight.scheduled.out <= to,
        ),
      );
    });
  }

  // Every operator in the catalog is seeded.
  airline(_icao: string, context: CallContext): Promise<AirlineInfo | null> {
    return this.call('/operators/{id}', context, {}, () => null);
  }

  airport(code: string, context: CallContext): Promise<AirportInfo | null> {
    return this.call('/airports/{id}', context, { airportIcao: code }, () => {
      const entry = Object.entries(FAKE_AIRPORTS).find(
        ([icao, airport]) => icao === code || airport.iata === code,
      );
      if (entry === undefined) {
        return null;
      }
      const [icao, airport] = entry;
      return {
        icao,
        iata: airport.iata,
        lid: null,
        name: `${airport.city} Airport`,
        city: airport.city,
        countryCode: null,
        latitude: airport.latitude,
        longitude: airport.longitude,
        timeZone: airport.timeZone,
      };
    });
  }
}
