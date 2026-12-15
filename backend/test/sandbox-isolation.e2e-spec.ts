import { sql } from 'drizzle-orm';

import { Database } from '../src/core/database/index.js';
import { answersOnPreview } from '../src/preview/preview.js';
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
  streamOf,
} from './support/sandboxes.js';

// Two sandboxes on one Preview Server (src/preview/, docs/api.md
// "Sandboxes"), each a phone with X-Deplane-Device and no key: every query
// a sandbox may run answers from the caller's own sandbox, so what one does
// never shows in the other's answers; the event stream tells a sandbox only
// of its own changes; and a sandbox's phone is its own, which neither the
// shared preview (with a key or none) nor another sandbox can register,
// silence or remove.
await vi.hoisted(async () => {
  (await import('./support/sandbox-env.js')).sandboxEnv();
  process.env.OPEN_ACCESS = 'on';
});

/** In the fake's timetable, not in the seed: what A saves. */
const EXTRA = 'UAL2113-KSFO-2026-11-27';

const STATUS = (device: string) =>
  `{ pushStatus(deviceId: "${device}") { configured device { id hasApnsToken hasStartToken } } }`;

/** Every query a sandbox may run, each asking what would show another sandbox's data. */
const READS: Record<string, (device: string) => string> = {
  myFlights: () => '{ myFlights { flights { id saved phase } past { id } } }',
  flight: () => `{ flight(id: "${EXTRA}") { id saved } }`,
  flightsByNumber: () =>
    '{ flightsByNumber(airline: "UA", number: "2113", on: "2026-11-27") { id saved } }',
  flightsByRoute: () =>
    '{ flightsByRoute(origin: "SFO", destination: "LAX", on: "2026-11-27") { id saved } }',
  pushStatus: STATUS,
  pushRegistration: () => '{ pushRegistration { tokens topic } }',
  viewer: () => '{ viewer { id canManageServer } }',
  serverInfo: () => '{ serverInfo { id previewOnly } }',
  setupStatus: () => '{ setupStatus { previewOnly liveFlights phonesPaired } }',
  mockClock: () => '{ mockClock { now speed ownTime } }',
  mockScenarios: () => '{ mockScenarios }',
};

/** Each of READS as `device` answers it. */
async function readAll(t: TestApp, device: string): Promise<Record<string, unknown>> {
  const answers: Record<string, unknown> = {};
  for (const [name, query] of Object.entries(READS)) {
    answers[name] = await asDevice(t, device, query(device));
  }
  return answers;
}

const SET_NOTIFY = 'mutation($d: ID!) { setDeviceNotify(deviceId: $d, notify: false) { id } }';
const REMOVE = 'mutation($d: ID!) { removeDevice(deviceId: $d) }';

describe('two sandboxes on one Preview Server (e2e)', () => {
  let t: TestApp;

  beforeEach(async () => {
    t = await startApp();
  });

  afterEach(async () => {
    await realClocks(t, SANDBOX_A, SANDBOX_B);
    await t.close();
  });

  it('reads every query a sandbox may run', async () => {
    const body = await asDevice<{ schema: { queryType: { fields: { name: string }[] } } }>(
      t,
      DEVICE_A,
      '{ schema: __schema { queryType { fields { name } } } }',
    );
    const allowed = body.data.schema.queryType.fields
      .map((field) => field.name)
      .filter((name) => answersOnPreview(`Query.${name}`, true));
    expect(Object.keys(READS).toSorted()).toEqual(allowed.toSorted());
  });

  it('answers each from the caller’s sandbox: what one does never shows in the other', async () => {
    const [gone = ''] = await myFlightIds(t, DEVICE_A);
    // Twice: B's own searches store what they find, which its next reads show.
    await readAll(t, DEVICE_B);
    const before = await readAll(t, DEVICE_B);
    // A saves a flight, takes a seeded one off, registers its phone and jumps its clock.
    expect(
      codeOf(await asDevice(t, DEVICE_A, `mutation { addFlight(id: "${EXTRA}") { id } }`)),
    ).toBe('ok');
    const removing = `mutation { removeFlight(id: "${gone}") }`;
    expect(codeOf(await asDevice(t, DEVICE_A, removing))).toBe('ok');
    expect(codeOf(await registerIn(t, DEVICE_A))).toBe('ok');
    const jump = 'mutation { setMockClock(jumpMinutes: 30, speed: 0) { ownTime } }';
    expect(codeOf(await asDevice(t, DEVICE_A, jump))).toBe('ok');
    expect(await readAll(t, DEVICE_B)).toEqual(before);
    // A's own answers show all of it.
    const mine = await readAll(t, DEVICE_A);
    expect(JSON.stringify(mine['myFlights'])).toContain(EXTRA);
    expect(JSON.stringify(mine['myFlights'])).not.toContain(`"${gone}"`);
    expect(mine['flight']).toEqual({ data: { flight: { id: EXTRA, saved: true } } });
    expect(JSON.stringify(mine['pushStatus'])).toContain(`"id":"${DEVICE_A}"`);
    expect(JSON.stringify(mine['mockClock'])).toContain('"ownTime":true');
    expect(before['flight']).toEqual({ data: { flight: { id: EXTRA, saved: false } } });
  });

  it('keeps a sandbox’s phone its own: nobody else registers, moves, silences or removes it', async () => {
    expect(codeOf(await registerIn(t, DEVICE_A))).toBe('ok');
    const vars = { d: DEVICE_A };
    const asKeyed = (query: string) => t.preview(query, vars);
    const answers = [
      // The shared preview with no key (OPEN_ACCESS), then with a key…
      await registerIn(t, DEVICE_A, null),
      await asDevice(t, null, SET_NOTIFY, vars),
      await asDevice(t, null, REMOVE, vars),
      await asKeyed(SET_NOTIFY),
      await asKeyed(REMOVE),
      // …and another sandbox naming it.
      await registerIn(t, DEVICE_A, DEVICE_B),
      await asDevice(t, DEVICE_B, SET_NOTIFY, vars),
      await asDevice(t, DEVICE_B, REMOVE, vars),
    ];
    expect(answers.map((answer) => codeOf(answer))).toEqual(
      Array.from({ length: 8 }, () => 'FORBIDDEN'),
    );
    const status = await asDevice(t, DEVICE_A, STATUS(DEVICE_A));
    expect(JSON.stringify(status)).toContain(`"id":"${DEVICE_A}"`);
    const stored = await t.app
      .get(Database)
      .db.execute<{ notify: boolean }>(sql`select notify from devices where id = ${DEVICE_A}`);
    expect(stored.rows).toEqual([{ notify: true }]);
    // Its own requests still can.
    expect(codeOf(await asDevice(t, DEVICE_A, SET_NOTIFY, vars))).toBe('ok');
    expect(await asDevice(t, DEVICE_A, REMOVE, vars)).toEqual({ data: { removeDevice: true } });
  });

  it('tells a sandbox’s event stream of its own changes only', async () => {
    await myFlightIds(t, DEVICE_A);
    await myFlightIds(t, DEVICE_B);
    await t.app.listen(0, '127.0.0.1');
    const base = await t.app.getUrl();
    const aborting = new AbortController();
    const open = async (device: string) =>
      streamOf(
        await fetch(`${base}/api/events`, {
          headers: { 'X-Deplane-Device': device },
          signal: aborting.signal,
        }),
      );
    const [a, b] = [await open(DEVICE_A), await open(DEVICE_B)];
    expect(await a(/: connected\n\n/u, 5000)).toContain(': connected');
    expect(await b(/: connected\n\n/u, 5000)).toContain(': connected');
    // What the seeds told each, gathered for 250 ms (change-feed.ts), out of the way first.
    const never = /(?!)/u;
    await a(never, 800);
    await b(never, 100);
    await asDevice(t, DEVICE_A, `mutation { addFlight(id: "${EXTRA}") { id } }`);
    const changed = /event: changed\n/u;
    expect(await a(changed, 5000)).toContain('event: changed');
    // Well past the feed's gathering: B was told nothing.
    expect(await b(changed, 1500)).not.toContain('event: changed');
    aborting.abort();
  });
});
