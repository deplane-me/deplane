import { setTimeout as sleep } from 'node:timers/promises';

import { Injectable } from '@nestjs/common';

import { announcementFrom, dayEntry, delayFrom, faultFrom, viewOf } from './admin.js';
import { answerCall } from './aeroapi.js';
import { MockClockService } from './clock.service.js';
import { BadRequest, ensureTimetable, newFlight, type NewFlight } from './flights.js';
import { MockLog } from './log.js';
import type { Flight } from './model.js';
import { MockStore } from './store.js';
import { DAY, iso, parseInstant } from './time.js';

// The AeroAPI mock in the backend: answers the mock data source's AeroAPI calls in
// this process (transport), and the admin API's (mock.controller.ts). Its
// `now` is the mock data source's clock (clock.service.ts: real time, or its
// time-lapse), or X-Mock-Now on a request to the admin API.

/** The seed the timetable's scenarios and jitter come from: the same flights on every deployment. */
const SEED = 'flights';
const PREFIX = '/aeroapi';

@Injectable()
export class MockService {
  constructor(
    private readonly store: MockStore,
    private readonly log: MockLog,
    private readonly clock: MockClockService,
  ) {}

  /** For AeroApiClient: a request answered here, as fetch would answer it from FlightAware. */
  readonly transport = async (url: URL, init: RequestInit): Promise<Response> => {
    const key = new Headers(init.headers).get('x-apikey');
    const query = Object.fromEntries(url.searchParams);
    const result = await this.aeroapi(
      url.pathname.slice(PREFIX.length),
      query,
      key,
      this.clock.now(),
    );
    return new Response(JSON.stringify(result.body), {
      status: result.status,
      headers: { 'content-type': 'application/json; charset=UTF-8' },
    });
  };

  /** One AeroAPI call at `now`: faults first, then the answer; logged. */
  async aeroapi(path: string, query: Record<string, string>, key: string | null, now: number) {
    const fault = await this.store.takeFault(path);
    if (fault !== undefined && fault.delayMs > 0) {
      await sleep(fault.delayMs);
    }
    const result = await answerCall(path, query, key, fault, {
      store: this.store,
      log: this.log,
      seed: SEED,
      now,
    });
    await this.log.logRequest({
      now,
      path,
      query,
      status: result.status,
      resultSets: result.resultSets,
      faFlightIds: result.faFlightIds,
    });
    return result;
  }

  /** X-Mock-Now when given (an ISO instant), else the mock data source's clock. */
  nowFrom(header: string | undefined): number {
    if (header === undefined) {
      return this.clock.now();
    }
    const at = parseInstant(header);
    if (at === null) {
      throw new BadRequest(`X-Mock-Now must be an ISO 8601 instant, not "${header}"`);
    }
    return at.getTime();
  }

  async health(now: number) {
    return {
      ok: true,
      seed: SEED,
      flights: await this.store.countFlights(),
      now: iso(new Date(now)),
    };
  }

  reset(): Promise<void> {
    return this.store.reset();
  }

  /** What leaves on a UTC day, each with its status at `now`. */
  async day(on: string | undefined, now: number) {
    const start = parseInstant(on ?? iso(new Date(now)).slice(0, 10))?.getTime();
    if (start === undefined) {
      throw new BadRequest('on: a date');
    }
    await ensureTimetable(this.store, SEED, start, start + DAY);
    const flights = await this.store.leaving(start, start + DAY - 1);
    const announcements = await this.store.announcementsOf(
      flights.map((flight) => flight.faFlightId),
    );
    return flights.map((flight) =>
      dayEntry(flight, announcements.get(flight.faFlightId) ?? [], now),
    );
  }

  async create(input: NewFlight, now: number) {
    const made = newFlight(SEED, input, now);
    const stored = await this.store.insertFlights([made]);
    if (stored.length === 0) {
      throw new BadRequest(`There is already a flight ${made.flight.faFlightId}`);
    }
    return this.viewOf(made.flight, now);
  }

  async view(faFlightId: string, now: number) {
    const flight = await this.store.flight(faFlightId);
    return flight === undefined ? null : this.viewOf(flight, now);
  }

  /** Adds an announcement; a string says why it's too late for it. */
  async announce(faFlightId: string, body: unknown, now: number) {
    const flight = await this.store.flight(faFlightId);
    if (flight === undefined) {
      return null;
    }
    const announcement = announcementFrom(
      flight,
      await this.store.announcements(faFlightId),
      body,
      now,
    );
    if (typeof announcement === 'string') {
      return announcement;
    }
    await this.store.addAnnouncement(faFlightId, announcement);
    return this.viewOf(flight, now);
  }

  async transitions(onlyBad: boolean) {
    const all = await this.log.transitions();
    return onlyBad ? all.filter((item) => !item.allowed) : all;
  }

  addDelay(code: string, body: unknown): Promise<void> {
    return this.store.addAirportDelay(delayFrom(code, body));
  }

  addFault(body: unknown): Promise<void> {
    return this.store.addFault(faultFrom(body));
  }

  requests(limit: number) {
    return this.log.requests(limit);
  }

  /** A flight for the admin API: its plan, announcements, the answer at `now` and what was served. */
  private async viewOf(flight: Flight, now: number) {
    const announcements = await this.store.announcements(flight.faFlightId);
    return {
      ...viewOf(flight, announcements, now),
      served: await this.log.served(flight.faFlightId),
      transitions: await this.log.transitions(flight.faFlightId),
    };
  }
}
