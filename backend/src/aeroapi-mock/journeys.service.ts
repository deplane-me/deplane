import { Injectable } from '@nestjs/common';

import { MOCK } from '../data-source.js';
import { FlightsService } from '../flights/flights.service.js';
import type { FlightRecord } from '../flights/record.js';
import { MockClockService, type MockClockState } from './clock.service.js';
import { MockService } from './mock.service.js';

// startMockJourney in the mock data source (mock-clock.resolver.ts): a mock
// flight made, the clock set going, the flight saved. Apart from the
// resolver because it saves through the flights, which the mock's own module
// can't import (the mock is their provider): preview/sandboxes.module.ts
// provides it.

export interface JourneyAsk {
  scenario: string;
  origin: string;
  destination: string;
  speed: number;
  leadMinutes: number;
}

@Injectable()
export class MockJourneys {
  constructor(
    private readonly clock: MockClockService,
    private readonly mock: MockService,
    private readonly flights: FlightsService,
  ) {}

  /** A mock flight leaving `leadMinutes` from the mock data source's now, flying `scenario`, saved there for the user, the clock going at `speed`. */
  async start(
    userId: string,
    ask: JourneyAsk,
  ): Promise<{ flight: FlightRecord; clock: MockClockState }> {
    const now = this.clock.state().now.getTime();
    const view = await this.mock.create(
      {
        airline: 'UA',
        origin: ask.origin,
        destination: ask.destination,
        departInMinutes: ask.leadMinutes,
        scenario: ask.scenario,
        jitter: true,
      },
      now,
    );
    const made = view.flight;
    // The clock first: saving starts its Live Activity, whose times are the clock's.
    const clock = await this.clock.set({ speed: ask.speed });
    const flight = await this.flights.add(
      MOCK,
      userId,
      `${made.ident}-${made.origin}-${made.localDate}`,
    );
    return { flight, clock };
  }
}
