import { Args, Context, Float, Int, Mutation, Query, Resolver } from '@nestjs/graphql';

import { badInput } from '../errors.js';
import type { GraphqlContext } from '../graphql/loaders.js';
import { SandboxControls } from '../preview/controls.service.js';
import { MockClockService } from './clock.service.js';
import { BadRequest } from './flights.js';
import { MockJourneys } from './journeys.service.js';
import { MockClock } from './mock-clock.model.js';
import { MockJourney } from './mock-journey.model.js';
import { SCENARIOS } from './scenarios.js';

/** How long before departure a journey's flight is made: inside the Live Activity's 3-hour start. */
const LEAD_MINUTES = 170;

/** The mock's BadRequest as the API's BAD_INPUT. */
async function asBadInput<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    throw error instanceof BadRequest ? badInput(error.message) : error;
  }
}

/** The caller's sandbox on a Preview Server (X-Deplane-Device), else null: the mock data source's controls. */
const sandboxOf = (context: GraphqlContext): string | null =>
  context.previewDevice === null ? null : context.dataSource;

/**
 * The mock data source's clock and journeys (README.md beside this, "The clock"),
 * for the app's Mock mode. Always the mock data source's, whatever X-Flights-Mode
 * says: nothing here touches live or the preview. On a Preview Server, from
 * a device's sandbox (X-Deplane-Device), each acts on that sandbox instead
 * (preview/controls.service.ts); with no sandbox they're refused there
 * (preview/preview.ts).
 */
@Resolver()
export class MockClockResolver {
  constructor(
    private readonly clock: MockClockService,
    private readonly journeys: MockJourneys,
    private readonly sandboxes: SandboxControls,
  ) {}

  @Query(() => MockClock, {
    description:
      'Added: the mock data source’s clock; on a Preview Server, the caller’s sandbox’s (X-Deplane-Device).',
  })
  mockClock(@Context() context: GraphqlContext): MockClock {
    const sandbox = sandboxOf(context);
    return sandbox === null ? this.clock.state() : this.sandboxes.clock(sandbox);
  }

  @Query(() => [String], {
    description:
      'Added: the mock’s scenarios, for startMockJourney: on-time, delayed, diverted …; in a sandbox, the four its flights fly (on-time, delayed, cancelled, diverted).',
  })
  mockScenarios(@Context() context: GraphqlContext): string[] {
    return sandboxOf(context) === null ? Object.keys(SCENARIOS) : this.sandboxes.scenarios();
  }

  @Mutation(() => MockClock, {
    description:
      'Added: sets the mock data source’s clock going at `speed` (0 paused, 1 real time, up to 600), and/or jumps it ahead, to `jumpTo` or by `jumpMinutes`. Only forward (BAD_INPUT otherwise). Polls and pushes due by the new time happen at once. In a sandbox on a Preview Server, the sandbox’s own clock (up to 60).',
  })
  setMockClock(
    @Context() context: GraphqlContext,
    @Args('speed', { type: () => Float, nullable: true }) speed: number | null,
    @Args('jumpTo', { type: () => Date, nullable: true }) jumpTo: Date | null,
    @Args('jumpMinutes', { type: () => Int, nullable: true }) jumpMinutes: number | null,
  ): Promise<MockClock> {
    const sandbox = sandboxOf(context);
    const change = { speed, jumpTo, jumpMinutes };
    return asBadInput(() =>
      sandbox === null ? this.clock.set(change) : this.sandboxes.setClock(sandbox, change),
    );
  }

  @Mutation(() => MockJourney, {
    description:
      'Added: a whole journey in minutes. Makes a mock flight leaving `leadMinutes` from the mock data source’s now (2 h 50 by default: inside the Live Activity’s start), flying `scenario`, saves it in the mock data source (as addFlight with X-Flights-Mode: mock), and sets the clock going at `speed` (60 by default: an hour a minute). In a sandbox on a Preview Server: the next preview flight flying `scenario` (on that route if one does), saved in the sandbox, whose clock jumps to `leadMinutes` before it leaves and goes at `speed` (up to 60).',
  })
  startMockJourney(
    @Context() context: GraphqlContext,
    @Args('scenario', { defaultValue: 'on-time' }) scenario: string,
    @Args('origin', { defaultValue: 'SFO' }) origin: string,
    @Args('destination', { defaultValue: 'LAX' }) destination: string,
    @Args('speed', { type: () => Float, defaultValue: 60 }) speed: number,
    @Args('leadMinutes', { type: () => Int, defaultValue: LEAD_MINUTES }) leadMinutes: number,
  ): Promise<MockJourney> {
    const sandbox = sandboxOf(context);
    const ask = { scenario, origin, destination, speed, leadMinutes };
    return asBadInput(() =>
      sandbox === null
        ? this.journeys.start(context.userId, ask)
        : this.sandboxes.journey(sandbox, context.userId, ask),
    );
  }

  @Mutation(() => MockClock, {
    description:
      'Added: the mock data source from nothing: its saved flights, polls, pushes, spend and trail gone, the mock’s flights made again, and its clock back on real time. Phones stay registered. In a sandbox on a Preview Server: the sandbox emptied the same way (its phone stays), back on real time, and seeded again.',
  })
  async resetMockWorld(@Context() context: GraphqlContext): Promise<MockClock> {
    const sandbox = sandboxOf(context);
    if (sandbox !== null) {
      return this.sandboxes.reset(sandbox, context.userId);
    }
    await this.clock.resetWorld();
    return this.clock.state();
  }
}
