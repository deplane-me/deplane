import request from 'supertest';
import { z } from 'zod';

import type { StubPush } from './support/apns-stub.js';
import { startApp, type TestApp } from './support/app.js';
import {
  ACTIVITY,
  ALERTS,
  register,
  reportActivity,
  send,
  startDue,
  STARTS,
  stateOf,
} from './support/push.js';

// The mock data source's time-lapse end to end (src/aeroapi-mock/, its README's
// "The clock"): startMockJourney makes a mock flight 2 h 50 before it
// leaves, saves it and sets the mock data source's clock at 60×; the real clock
// (the test's) moves 5 seconds a step, five minutes of the mock data source's,
// and the job worker runs what's due by the real clock, as it does in
// production. The whole journey, Live Activity and alerts included, takes
// minutes of real time, and APNs gets real times where iOS needs them.
const stub = await vi.hoisted(async () => {
  process.env.RATE_LIMIT_PER_MINUTE = '1000';
  const { startApnsStub } = await import('./support/apns-stub.js');
  return startApnsStub();
});

afterAll(async () => {
  await stub.stop();
});

const NOW = '2026-11-27T20:00:00Z';
const seconds = (count: number) => count * 1000;
const STEP_MS = seconds(5);
/** After the gate, how long the steps go on: the activity's end and the last look. */
const AFTER_GATE_MS = seconds(120);

const ClockSchema = z.object({
  now: z.string(),
  speed: z.number(),
  ownTime: z.boolean(),
  realNow: z.string(),
});
const CLOCK = 'now speed ownTime realNow';
const JourneySchema = z.object({
  startMockJourney: z.object({ flight: z.object({ id: z.string() }), clock: ClockSchema }),
});
const FlightSchema = z.object({
  flight: z
    .object({
      phase: z.string(),
      departure: z.object({ actualOut: z.string().nullable() }),
      arrival: z.object({ actualIn: z.string().nullable() }),
    })
    .nullable(),
});
const GqlSchema = z.object({
  data: z.unknown(),
  errors: z
    .array(z.object({ message: z.string(), extensions: z.object({ code: z.string() }) }))
    .optional(),
});
const ApsSchema = z.object({
  timestamp: z.number(),
  'stale-date': z.number().optional(),
  'dismissal-date': z.number().optional(),
});

/** Each Live Activity push's aps fields that iOS acts on: its stale-date as its timestamp when it has none. */
const apsOf = (pushes: StubPush[]) =>
  pushes.map((push) => {
    const aps = ApsSchema.parse(push.body.aps);
    return { timestamp: aps.timestamp, stale: aps['stale-date'] ?? aps.timestamp };
  });

/** The pushes whose timestamp isn't between two real instants (whole seconds). */
const outsideOf = (aps: { timestamp: number }[], start: number, end: number) =>
  aps.filter((each) => each.timestamp < start || each.timestamp > end);

describe('the mock data source’s time-lapse (e2e, APNs stub)', () => {
  let t: TestApp;

  /** GraphQL in the mock data source: its data and errors. */
  const mock = async (query: string, variables?: Record<string, unknown>) => {
    const response = await request(t.app.getHttpServer())
      .post('/graphql')
      .set('Authorization', `Bearer ${t.key}`)
      .set('X-Flights-Mode', 'mock')
      .send({ query, variables });
    return GqlSchema.parse(response.body);
  };
  /** As TestApp's gql, in the mock data source: for the push helpers. */
  const mockGql: TestApp['gql'] = async (query, variables) => {
    const response = await request(t.app.getHttpServer())
      .post('/graphql')
      .set('Authorization', `Bearer ${t.key}`)
      .set('X-Flights-Mode', 'mock')
      .send({ query, variables });
    // What the server answered, as the helper says it is (as startApp's gql).
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    return response.body as never;
  };
  const clockNow = async () =>
    z.object({ mockClock: ClockSchema }).parse((await mock(`{ mockClock { ${CLOCK} } }`)).data)
      .mockClock;
  const flight = async (id: string) =>
    FlightSchema.parse(
      (
        await mock(
          'query($id: ID!) { flight(id: $id) { phase departure { actualOut } arrival { actualIn } } }',
          { id },
        )
      ).data,
    ).flight;
  const journey = async (args: string) =>
    JourneySchema.parse(
      (await mock(`mutation { startMockJourney(${args}) { flight { id } clock { ${CLOCK} } } }`))
        .data,
    ).startMockJourney;

  /** The real clock a step on, and what the worker would run: polls, the start window, sends. */
  const step = async () => {
    t.clock.advance(STEP_MS);
    await t.poll();
    await startDue(t);
    await send(t);
  };

  /**
   * Steps until the flight has been at the gate a while: the phone reports
   * the activity the push-to-start began, as it would. Returns the real
   * time it took.
   */
  async function flyToTheGate(id: string): Promise<number> {
    let reported = false;
    let atGate: number | null = null;
    for (let index = 0; index < 600; index += 1) {
      await step();
      if (!reported && stub.to(STARTS).length > 0) {
        await reportActivity(mockGql, id);
        reported = true;
        await send(t);
      }
      if (atGate === null && typeof (await flight(id))?.arrival.actualIn === 'string') {
        atGate = t.clock.now().getTime();
      }
      if (atGate !== null && t.clock.now().getTime() - atGate > AFTER_GATE_MS) {
        break;
      }
    }
    return t.clock.now().getTime() - Date.parse(NOW);
  }

  beforeEach(async () => {
    t = await startApp(NOW);
    await mock('mutation { resetMockWorld { speed } }');
    stub.reset();
  });

  afterEach(async () => {
    await mock('mutation { resetMockWorld { speed } }');
    await t.close();
  });

  it('plays a delayed flight from saving to the gate in minutes: Live Activity, alerts, end', async () => {
    await register(mockGql, { startToken: STARTS, liveActivities: true });
    const started = await journey('scenario: "delayed", speed: 60');
    expect(started.clock).toMatchObject({ speed: 60, ownTime: true });
    const { id } = started.flight;
    expect(id).toMatch(/^UAL9\d{3}-KSFO-2026-11-27$/u);

    const took = await flyToTheGate(id);
    // 2 h 50 to departure and SFO to LAX, delayed, at 60×: under 10 minutes of real time.
    expect(took).toBeLessThan(seconds(600));
    expect((await flight(id))?.phase).toBe('ARRIVED');

    // Started by push once, updated along the way, ended at the gate.
    expect(stub.to(STARTS)).toHaveLength(1);
    const events = stub.events(ACTIVITY);
    expect(events.filter((event) => event === 'update').length).toBeGreaterThan(3);
    expect(events.at(-1)).toBe('end');
    // Alerts for what happened: the delay, and arriving.
    expect(stub.to(ALERTS).length).toBeGreaterThan(1);

    // iOS's times are real (the test's clock), never the mock data source's, which runs hours ahead.
    const start = Date.parse(NOW) / 1000;
    const end = t.clock.now().getTime() / 1000;
    const aps = apsOf([...stub.to(STARTS), ...stub.to(ACTIVITY)]);
    expect(outsideOf(aps, start, end)).toEqual([]);
    expect(aps.filter((each) => each.stale - each.timestamp > 3600)).toEqual([]);
    // The widget is told the data source's clock, to show its times and count down in real seconds.
    expect(stateOf(stub.to(ACTIVITY).at(-1))).toMatchObject({ clock: { speed: 60 } });
    // Hundreds of steps of the whole pipeline: several seconds on a busy runner,
    // over Vitest's 5 s default.
  }, 30_000);

  it('only goes forward, pauses, and starts again on a reset', async () => {
    const before = await clockNow();
    expect(before).toMatchObject({ speed: 1, ownTime: false, now: before.realNow });
    const jumped = await mock('mutation { setMockClock(jumpMinutes: 90) { now speed ownTime } }');
    expect(jumped.data).toEqual({
      setMockClock: { now: '2026-11-27T21:30:00Z', speed: 1, ownTime: true },
    });
    const back = await mock('mutation { setMockClock(jumpMinutes: -120) { now } }');
    expect(back.errors?.[0]?.extensions.code).toBe('BAD_INPUT');
    await mock('mutation { setMockClock(speed: 0) { speed } }');
    t.clock.advance(seconds(600));
    expect((await clockNow()).now).toBe('2026-11-27T21:30:00Z');
    await mock('mutation { setMockClock(speed: 10) { speed } }');
    t.clock.advance(seconds(60));
    expect((await clockNow()).now).toBe('2026-11-27T21:40:00Z');
    // Live stays on the real clock throughout.
    const live = await t.gql<{ usage: { month: string } }>('{ usage { month } }');
    expect(live.data.usage.month).toBe('2026-11');
    await mock('mutation { resetMockWorld { speed } }');
    expect(await clockNow()).toMatchObject({ speed: 1, ownTime: false });
  });

  it('runs a saved flight’s polls by its clock: paused, nothing; a jump runs what came due', async () => {
    const { id } = (await journey('speed: 0')).flight;
    // Paused: however long the real clock runs, the flight stays where it was.
    t.clock.advance(seconds(3600));
    await t.poll();
    expect((await flight(id))?.departure.actualOut).toBeNull();
    // Over three hours ahead: past departure, so the poll due runs and sees it gone.
    await mock('mutation { setMockClock(jumpMinutes: 200) { now } }');
    t.clock.advance(seconds(1));
    expect(await t.poll()).toBeGreaterThan(0);
    expect((await flight(id))?.departure.actualOut).not.toBeNull();
  });
});
