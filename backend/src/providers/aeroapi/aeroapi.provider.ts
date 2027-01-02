import { addDays, isoSeconds, utcWindowOf, zonedToUtc } from '../../time.js';
import type { Observed } from '../observation.js';
import type {
  AirlineInfo,
  AirportInfo,
  CallContext,
  FlightProvider,
  LegRef,
  Position,
} from '../provider.js';
import type { AeroApiClient } from './client.js';
import { fromFlight, fromTimetable, fromTrack, withPlannedDestinations } from './mapping.js';
import {
  AirportResponse,
  FlightsResponse,
  OperatorResponse,
  SchedulesResponse,
  TrackResponse,
} from './schemas.js';
import { hasTimetableAt, liveWindowOf, recentWindow, sameFlight, type Window } from './windows.js';

const observed = (items: Observed | undefined): items is Observed => items !== undefined;

type TimetableQuery = Record<string, string | number | boolean>;

/** FlightAware's AeroAPI v4, as a FlightProvider. */
export class AeroApiProvider implements FlightProvider {
  readonly name = 'aeroapi' as const;

  constructor(
    private readonly client: AeroApiClient,
    private readonly now: () => Date,
  ) {}

  coversLive(localDate: string): boolean {
    return liveWindowOf(localDate, this.now()) !== null;
  }

  private hasTimetable(localDate: string): boolean {
    return hasTimetableAt(localDate, this.now());
  }

  /** /flights/{ident}: an ident, registration or fa_flight_id. */
  private async flights(
    ident: string,
    query: Record<string, string>,
    context: CallContext,
  ): Promise<Observed[]> {
    const body = await this.client.get({
      endpoint: '/flights/{ident}',
      path: `/flights/${encodeURIComponent(ident)}`,
      query,
      schema: FlightsResponse,
      context,
      about: { ident },
    });
    return withPlannedDestinations(
      (body?.flights ?? []).map((flight) => fromFlight(flight)).filter((item) => observed(item)),
    );
  }

  private async timetable(
    window: Window,
    query: TimetableQuery,
    maxPages: number,
    context: CallContext,
  ): Promise<Observed[]> {
    const body = await this.client.get({
      endpoint: '/schedules/{date_start}/{date_end}',
      path: `/schedules/${isoSeconds(window.start)}/${isoSeconds(window.end)}`,
      query,
      schema: SchedulesResponse,
      maxPages,
      context,
      // A number's timetable, or an airport's departures.
      about:
        query.airline === undefined
          ? { airportIcao: String(query.origin) }
          : { ident: `${String(query.airline)}${String(query.flight_number)}` },
    });
    return fromTimetable(body?.scheduled ?? []);
  }

  async byNumber(
    airlineIcao: string,
    flightNumber: string,
    localDate: string,
    context: CallContext,
  ): Promise<Observed[]> {
    // /schedules takes a whole flight number: a suffixed one (60A) has only live data.
    const query =
      this.hasTimetable(localDate) && /^\d+$/u.test(flightNumber)
        ? { airline: airlineIcao, flight_number: Number(flightNumber), include_codeshares: true }
        : null;
    const liveWindow = liveWindowOf(localDate, this.now());
    if (liveWindow !== null) {
      const live = await this.liveByNumber(
        `${airlineIcao}${flightNumber}`,
        localDate,
        liveWindow,
        query,
        context,
      );
      if (live.length > 0) {
        return live;
      }
    }
    return query === null ? [] : this.timetableByNumber(localDate, query, context);
  }

  /**
   * A number's live flights over the part of the day /flights covers; for a
   * day running past that, the rest from the timetable, each flight once.
   */
  private async liveByNumber(
    ident: string,
    localDate: string,
    liveWindow: Window,
    query: TimetableQuery | null,
    context: CallContext,
  ): Promise<Observed[]> {
    const window = utcWindowOf(localDate);
    const live = await this.flights(
      ident,
      {
        ident_type: 'designator',
        start: isoSeconds(liveWindow.start),
        end: isoSeconds(liveWindow.end),
      },
      context,
    );
    if (live.length === 0 || liveWindow.end >= window.end || query === null) {
      return live;
    }
    const later = await this.timetable(
      { start: liveWindow.end, end: window.end },
      query,
      1,
      context,
    );
    return [...live, ...later.filter((entry) => !live.some((item) => sameFlight(item, entry)))];
  }

  /** A number's day from the timetable, with the live data of what it names, near enough. */
  private async timetableByNumber(
    localDate: string,
    query: TimetableQuery,
    context: CallContext,
  ): Promise<Observed[]> {
    const timetable = await this.timetable(utcWindowOf(localDate), query, 1, context);
    // A marketing number's timetable names the operated flight; near enough,
    // ask for that flight's live data by its id.
    if (!this.coversLive(localDate)) {
      return timetable;
    }
    const live = await Promise.all(
      timetable.map((entry) =>
        entry.observation.externalId === null
          ? Promise.resolve([entry])
          : this.flights(entry.observation.externalId, { ident_type: 'fa_flight_id' }, context),
      ),
    );
    return live.flat();
  }

  byRoute(
    route: {
      originIcao: string;
      destinationIcao: string | null;
      localDate: string;
      timeZone: string;
    },
    context: CallContext,
  ): Promise<Observed[]> {
    if (!this.hasTimetable(route.localDate)) {
      return Promise.resolve([]);
    }
    // The local day exactly, in the origin's zone, so the pages are that day's.
    const window = {
      start: zonedToUtc(route.localDate, '00:00', route.timeZone),
      end: zonedToUtc(addDays(route.localDate, 1), '00:00', route.timeZone),
    };
    return this.timetable(
      window,
      {
        origin: route.originIcao,
        ...(route.destinationIcao === null ? {} : { destination: route.destinationIcao }),
        include_codeshares: false,
      },
      // 15 a page: 30 covers nearly every pair of airports in a day. An
      // airport alone (iOS 1.0's search) stops at its first 45.
      route.destinationIcao === null ? 3 : 2,
      context,
    );
  }

  async leg(ref: LegRef, context: CallContext): Promise<Observed[]> {
    if (ref.externalId !== null) {
      const live = await this.flights(ref.externalId, { ident_type: 'fa_flight_id' }, context);
      if (live.length > 0) {
        return live;
      }
    }
    return this.byNumber(ref.airlineIcao, ref.flightNumber, ref.localDepartureDate, context);
  }

  byExternalId(externalId: string, context: CallContext): Promise<Observed[]> {
    return this.flights(externalId, { ident_type: 'fa_flight_id' }, context);
  }

  /**
   * /flights/{id}/track, with its surface positions: the only endpoint that's
   * right on the ground (/flights/{id}/position gives the last one in the air).
   */
  async groundTrack(externalId: string, context: CallContext): Promise<Position[]> {
    const body = await this.client.get({
      endpoint: '/flights/{id}/track',
      path: `/flights/${encodeURIComponent(externalId)}/track`,
      query: { include_surface_positions: true },
      schema: TrackResponse,
      context,
      about: { ident: externalId },
    });
    return (body?.positions ?? []).map((position) => fromTrack(position));
  }

  /** /flights/{ident} by designator over past bounds (windows.ts's recentWindow); one page. */
  recentByNumber(airline: string, number: string, from: Date, to: Date, context: CallContext) {
    const window = recentWindow(from, to, this.now());
    const bounds = window && { start: isoSeconds(window.start), end: isoSeconds(window.end) };
    return bounds === null
      ? Promise.resolve([])
      : this.flights(`${airline}${number}`, { ident_type: 'designator', ...bounds }, context);
  }

  aircraftLegs(registration: string, from: Date, to: Date, context: CallContext) {
    return this.flights(
      registration,
      { ident_type: 'registration', start: isoSeconds(from), end: isoSeconds(to) },
      context,
    );
  }

  async airline(icao: string, context: CallContext): Promise<AirlineInfo | null> {
    const body = await this.client.get({
      endpoint: '/operators/{id}',
      path: `/operators/${encodeURIComponent(icao)}`,
      schema: OperatorResponse,
      context,
    });
    if (body === null) {
      return null;
    }
    return {
      icao: body.icao ?? icao,
      iata: body.iata ?? null,
      name: body.name,
      country: body.country ?? null,
    };
  }

  async airport(code: string, context: CallContext): Promise<AirportInfo | null> {
    const body = await this.client.get({
      endpoint: '/airports/{id}',
      path: `/airports/${encodeURIComponent(code)}`,
      schema: AirportResponse,
      context,
      about: { airportIcao: code },
    });
    if (body === null) {
      return null;
    }
    return {
      icao: body.code_icao ?? body.airport_code,
      iata: body.code_iata ?? null,
      lid: body.code_lid ?? null,
      name: body.name,
      city: body.city ?? null,
      countryCode: body.country_code ?? null,
      latitude: body.latitude,
      longitude: body.longitude,
      timeZone: body.timezone,
    };
  }
}
