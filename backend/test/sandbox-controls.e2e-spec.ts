import { sql } from 'drizzle-orm';

import { Clock } from '../src/clock.js';
import { Database } from '../src/core/database/index.js';
import { startApp, type TestApp } from './support/app.js';
import {
  asDevice,
  codeOf,
  DEVICE_A,
  DEVICE_B,
  myFlightIds,
  realClocks,
  registerIn,
  SANDBOX_A,
  SANDBOX_B,
} from './support/sandboxes.js';

// The mock's controls in a sandbox (src/preview/controls.service.ts): on a
// Preview Server, setMockClock, startMockJourney and resetMockWorld from a
// device act on its own sandbox (its clock, a journey of preview flights in
// it, emptying and seeding it again), never on another sandbox, the shared
// preview or the mock data source; with no sandbox they're refused.
await vi.hoisted(async () => {
  (await import('./support/sandbox-env.js')).sandboxEnv();
  process.env.OPEN_ACCESS = 'on';
});

const CLOCK = 'now speed ownTime';
const NOON = '2026-11-27T20:00:00Z';
const EXTRA = 'UAL2113-KSFO-2026-11-27';

interface ClockBody {
  now: string;
  speed: number;
  ownTime: boolean;
}

const clockOf = async (t: TestApp, device: string) =>
  (await asDevice<{ mockClock: ClockBody }>(t, device, `{ mockClock { ${CLOCK} } }`)).data
    .mockClock;

const journey = (t: TestApp, device: string) =>
  asDevice<{ startMockJourney: { flight: { id: string; phase: string }; clock: ClockBody } }>(
    t,
    device,
    `mutation { startMockJourney { flight { id phase } clock { ${CLOCK} } } }`,
  );

const phaseOf = async (t: TestApp, device: string, id: string) =>
  (await asDevice<{ flight: { phase: string } }>(t, device, `{ flight(id: "${id}") { phase } }`))
    .data.flight.phase;

describe('the mock’s controls in a sandbox (e2e)', () => {
  let t: TestApp;

  beforeEach(async () => {
    t = await startApp();
  });

  afterEach(async () => {
    await realClocks(t, SANDBOX_A, SANDBOX_B);
    await t.close();
  });

  it('refuses them with no sandbox: the shared preview has nothing of the caller’s', async () => {
    const answers = [
      await asDevice(t, null, `{ mockClock { ${CLOCK} } }`),
      await asDevice(t, null, 'mutation { setMockClock(speed: 2) { speed } }'),
      await asDevice(t, null, 'mutation { startMockJourney { clock { speed } } }'),
      await asDevice(t, null, 'mutation { resetMockWorld { speed } }'),
    ];
    expect(answers.map((answer) => codeOf(answer))).toEqual([
      'FORBIDDEN',
      'FORBIDDEN',
      'FORBIDDEN',
      'FORBIDDEN',
    ]);
  });

  it('sets the caller’s sandbox’s clock, and no other', async () => {
    const set = await asDevice<{ setMockClock: ClockBody }>(
      t,
      DEVICE_A,
      `mutation { setMockClock(jumpMinutes: 60, speed: 0) { ${CLOCK} } }`,
    );
    expect(set.data.setMockClock).toEqual({
      now: '2026-11-27T21:00:00Z',
      speed: 0,
      ownTime: true,
    });
    expect(await clockOf(t, DEVICE_A)).toEqual(set.data.setMockClock);
    expect(await clockOf(t, DEVICE_B)).toEqual({ now: NOON, speed: 1, ownTime: false });
    expect(t.app.get(Clock).warpOf('mock')).toBeUndefined();
    const rows = await t.app
      .get(Database)
      .db.execute<{ data_source: string }>(sql`select data_source from aeroapi_mock.clock`);
    expect(rows.rows).toEqual([{ data_source: SANDBOX_A }]);
    // Only forward, and no faster than an hour a minute.
    const back = 'mutation { setMockClock(jumpTo: "2026-11-27T20:00:00Z") { speed } }';
    expect(codeOf(await asDevice(t, DEVICE_A, back))).toBe('BAD_INPUT');
    const fast = 'mutation { setMockClock(speed: 61) { speed } }';
    expect(codeOf(await asDevice(t, DEVICE_A, fast))).toBe('BAD_INPUT');
  });

  it('flies a journey in the caller’s sandbox, its flight going through its phases', async () => {
    const started = await journey(t, DEVICE_A);
    const { flight, clock } = started.data.startMockJourney;
    // SFO to LAX: the next hourly one leaving 2 h 50 or more from now, its clock jumped to then.
    expect(flight).toEqual({ id: 'UAL2115-KSFO-2026-11-27', phase: 'SCHEDULED' });
    expect(clock).toEqual({ now: '2026-11-27T20:10:00Z', speed: 60, ownTime: true });
    expect(await myFlightIds(t, DEVICE_A)).toContain(flight.id);
    expect(await myFlightIds(t, DEVICE_B)).not.toContain(flight.id);
    expect(await clockOf(t, DEVICE_B)).toEqual({ now: NOON, speed: 1, ownTime: false });
    // Five real minutes are five hours of the sandbox's: it leaves, flies and arrives.
    const phases = new Set<string>();
    for (let step = 0; step < 20; step += 1) {
      t.clock.advance(15_000);
      await t.poll();
      phases.add(await phaseOf(t, DEVICE_A, flight.id));
    }
    expect(phases).toContain('EN_ROUTE');
    expect(phases).toContain('ARRIVED');
    // B never stored it.
    const inB = await asDevice(t, DEVICE_B, `{ flight(id: "${flight.id}") { phase } }`);
    expect(inB).toEqual({ data: { flight: null } });
  });

  it('refuses a journey the sandbox’s flights don’t fly', async () => {
    const odd = 'mutation { startMockJourney(scenario: "runway-only") { clock { speed } } }';
    expect(codeOf(await asDevice(t, DEVICE_A, odd))).toBe('BAD_INPUT');
    const scenarios = await asDevice<{ mockScenarios: string[] }>(t, DEVICE_A, '{ mockScenarios }');
    expect(scenarios.data.mockScenarios).toEqual(['on-time', 'delayed', 'cancelled', 'diverted']);
  });

  it('resets the caller’s sandbox to its seed, its phone kept, and no other', async () => {
    const seeded = await myFlightIds(t, DEVICE_A);
    expect(codeOf(await registerIn(t, DEVICE_A))).toBe('ok');
    for (const device of [DEVICE_A, DEVICE_B]) {
      await asDevice(t, device, `mutation { addFlight(id: "${EXTRA}") { id } }`);
      await asDevice(t, device, 'mutation { setMockClock(jumpMinutes: 5) { speed } }');
    }
    const reset = await asDevice<{ resetMockWorld: ClockBody }>(
      t,
      DEVICE_A,
      `mutation { resetMockWorld { ${CLOCK} } }`,
    );
    expect(reset.data.resetMockWorld).toEqual({ now: NOON, speed: 1, ownTime: false });
    expect(await myFlightIds(t, DEVICE_A)).toEqual(seeded);
    const status = `{ pushStatus(deviceId: "${DEVICE_A}") { device { id } } }`;
    expect(await asDevice(t, DEVICE_A, status)).toEqual({
      data: { pushStatus: { device: { id: DEVICE_A } } },
    });
    // B's flight and clock are as B left them.
    expect(await myFlightIds(t, DEVICE_B)).toContain(EXTRA);
    expect((await clockOf(t, DEVICE_B)).now).toBe('2026-11-27T20:05:00Z');
  });
});
