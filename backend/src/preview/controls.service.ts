import { Injectable } from '@nestjs/common';

import {
  type ClockChange,
  MockClockService,
  type MockClockState,
} from '../aeroapi-mock/clock.service.js';
import { Database } from '../core/database/index.js';
import type { DataSource } from '../data-source.js';
import { FlightsService } from '../flights/flights.service.js';
import { PreviewSeedService } from '../flights/preview-seed.service.js';
import type { FlightRecord } from '../flights/record.js';
import { emptyDataSource } from '../sourced/gate.js';
import { type JourneyAsk, SANDBOX_SCENARIOS, sandboxJourney } from './journey.js';

// The mock's controls (setMockClock, startMockJourney, resetMockWorld:
// aeroapi-mock/mock-clock.resolver.ts) as a device's sandbox has them on a
// Preview Server (docs/api.md, "Mock controls in a sandbox"): each acts on
// the caller's own sandbox only (`preview:<device>`), never the mock data
// source, the shared preview or another sandbox.
//
// - its clock: the sandbox's own time (a row of its own in
//   aeroapi_mock.clock), which everything in the sandbox reads, the fake's
//   flights included; up to 60×, only forward.
// - a journey: the fake's next flight flying the scenario, saved in the
//   sandbox, its clock jumped to `leadMinutes` before it leaves and set going.
// - a reset: the sandbox emptied (its phone stays registered) and seeded
//   again, back on the real clock.

/** What a sandbox's reset keeps: its phone, and when it was last used. */
const KEPT_ON_RESET = new Set(['devices', 'preview_sandboxes']);

@Injectable()
export class SandboxControls {
  constructor(
    private readonly database: Database,
    private readonly clocks: MockClockService,
    private readonly flights: FlightsService,
    private readonly seed: PreviewSeedService,
  ) {}

  /** The scenarios a sandbox's journey flies (journey.ts). */
  scenarios(): string[] {
    return Object.keys(SANDBOX_SCENARIOS);
  }

  /** The sandbox's clock. */
  clock(sandbox: DataSource): MockClockState {
    return this.clocks.state(sandbox);
  }

  /** setMockClock in the sandbox. */
  setClock(sandbox: DataSource, change: ClockChange): Promise<MockClockState> {
    return this.clocks.set(change, sandbox);
  }

  /** startMockJourney in the sandbox: its clock to the journey's start and going at `speed`, then the flight saved. */
  async journey(
    sandbox: DataSource,
    userId: string,
    ask: JourneyAsk & { speed: number },
  ): Promise<{ flight: FlightRecord; clock: MockClockState }> {
    const plan = sandboxJourney(this.clocks.state(sandbox).now, ask);
    // The clock first: saving starts its Live Activity, whose times are the clock's.
    const clock = await this.clocks.set({ jumpTo: plan.startAt, speed: ask.speed }, sandbox);
    const flight = await this.flights.add(sandbox, userId, plan.flightId);
    return { flight, clock };
  }

  /** resetMockWorld in the sandbox: emptied but its phone, on the real clock, and seeded again. */
  async reset(sandbox: DataSource, userId: string): Promise<MockClockState> {
    await this.database.db.transaction(async (tx) => {
      await emptyDataSource(tx, sandbox, KEPT_ON_RESET);
      await this.clocks.realTime(tx, sandbox);
    });
    this.seed.forget(sandbox);
    await this.seed.ensure(sandbox, userId);
    return this.clocks.state(sandbox);
  }
}
