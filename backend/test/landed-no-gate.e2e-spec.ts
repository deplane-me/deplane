import { sql } from 'drizzle-orm';

import { Database } from '../src/core/database/index.js';
import { hours, minutes } from '../src/time.js';
import { aeroFlight, flights, UAL60_ID } from './support/aeroapi-fixtures.js';
import { AeroApiStub } from './support/aeroapi-stub.js';
import { startApp, type TestApp } from './support/app.js';
import { ACTIVITY, outbox, register, reportActivity, send, stateOf } from './support/push.js';

// A flight that lands and never gets a gate-arrival time (FlightAware has no
// gate feed for some: French Bee 720 into Newark, 2026-12-03), end to end
// against the AeroAPI stub and the APNs stub: polled every 5 minutes for the
// hour after wheels on, then over. The poll at the hour changes nothing, yet
// it ends the Live Activity and stops the polling; myFlights keeps it in
// `flights` for a day after it landed, then `past`.
const { port, apns } = await vi.hoisted(async () => {
  const chosen = 20_000 + (process.pid % 20_000) + 7;
  process.env.RATE_LIMIT_PER_MINUTE = '1000';
  process.env.FLIGHT_PROVIDER = 'aeroapi';
  process.env.AEROAPI_KEY = 'test-key-not-real';
  process.env.AEROAPI_BASE_URL = `http://127.0.0.1:${chosen}/aeroapi`;
  const { startApnsStub } = await import('./support/apns-stub.js');
  return { port: chosen, apns: await startApnsStub() };
});

const UA60 = 'UAL60-KSFO-2026-11-27';
const ON = '2026-11-28T22:20:00Z';
const seconds = (iso: string) => Date.parse(iso) / 1000;

/** UA 60 down in Melbourne at 22:20Z, its gate-arrival time never given. */
const down = aeroFlight({
  actual_out: '2026-11-28T06:58:00Z',
  actual_off: '2026-11-28T07:12:00Z',
  actual_on: ON,
  actual_in: null,
  gate_destination: null,
  progress_percent: 100,
  status: 'Arrived / Gate Arrival',
});

describe('a flight down with no gate time ever (e2e, AeroAPI and APNs stubs)', () => {
  const stub = new AeroApiStub();
  let t: TestApp;

  beforeAll(() => stub.start(port));
  afterAll(async () => {
    await stub.stop();
    await apns.stop();
  });

  beforeEach(async () => {
    stub.reset();
    apns.reset();
    t = await startApp();
    stub.on('/flights/UAL60', flights(aeroFlight()));
    await t.gql(`mutation { addFlight(id: "${UA60}") { id } }`);
  });

  afterEach(async () => {
    await t.close();
  });

  const nextPoll = async () => {
    const result = await t.app
      .get(Database)
      .db.execute<{ next: Date | null; reason: string }>(
        sql`select next_poll_at as next, reason from tracking`,
      );
    return result.rows[0];
  };

  const mine = async () =>
    (
      await t.gql<{ myFlights: { flights: { id: string }[]; past: { id: string }[] } }>(
        '{ myFlights { flights { id } past { id } } }',
      )
    ).data.myFlights;

  it('polls it for the hour after wheels on, then ends its Live Activity and stops, on a poll that changed nothing', async () => {
    await register(t.gql, { liveActivities: true });
    expect((await reportActivity(t.gql, UA60)).data.registerLiveActivity).toBe(true);
    stub.on(`/flights/${UAL60_ID}`, flights(down));
    t.clock.set('2026-11-28T22:25:00Z');
    expect(await t.poll()).toBe(1);
    await send(t);
    expect(apns.events(ACTIVITY).at(-1)).toBe('update');
    // Every 5 minutes, the last planned for the hour (23:20), not past it.
    let polls = 0;
    while (t.clock.now() < new Date('2026-11-28T23:20:00Z')) {
      t.clock.advance(minutes(5));
      polls += await t.poll();
      await send(t);
    }
    expect(polls).toBe(11);
    // The poll at 23:20 was "Unchanged", and still ended it: as arrived, dismissed at 00:20.
    expect(apns.events(ACTIVITY).at(-1)).toBe('end');
    const end = apns.to(ACTIVITY).at(-1);
    expect(end?.body.aps['dismissal-date']).toBe(seconds('2026-11-29T00:20:00Z'));
    // Its last state says when it landed, not when it was expected at the gate.
    expect(stateOf(end)).toMatchObject({
      phase: 'LANDED',
      landed: true,
      arrived: false,
      arrives: seconds(ON),
      landing: seconds(ON),
    });
    expect(await outbox(t, "kind = 'end'")).toHaveLength(1);
    // Polling stopped: nothing more is asked, or sent.
    expect(await nextPoll()).toEqual({ next: null, reason: 'down 1 h and no gate time: stopped' });
    const asked = stub.requests.length;
    const pushed = apns.pushes.length;
    t.clock.advance(hours(2));
    expect(await t.poll()).toBe(0);
    await send(t);
    expect(stub.requests).toHaveLength(asked);
    expect(apns.pushes).toHaveLength(pushed);
  });

  it('ends its Live Activity with the polling even when the last poll found nothing', async () => {
    await register(t.gql, { liveActivities: true });
    await reportActivity(t.gql, UA60);
    stub.on(`/flights/${UAL60_ID}`, flights(down));
    t.clock.set('2026-11-28T23:15:00Z');
    expect(await t.poll()).toBe(1);
    await send(t);
    expect(apns.events(ACTIVITY).at(-1)).toBe('update');
    // FlightAware forgets it: the poll at the hour writes nothing.
    stub.on(`/flights/${UAL60_ID}`, flights());
    stub.on('/flights/UAL60', flights());
    t.clock.set('2026-11-28T23:20:00Z');
    expect(await t.poll()).toBe(1);
    await send(t);
    expect(apns.events(ACTIVITY).at(-1)).toBe('end');
    expect(apns.to(ACTIVITY).at(-1)?.body.aps['dismissal-date']).toBe(
      seconds('2026-11-29T00:20:00Z'),
    );
    expect((await nextPoll())?.next).toBeNull();
  });

  it('gives its gate estimate until the hour, then only its runway times', async () => {
    const arrival = async () =>
      (
        await t.gql<{ flight: { arrival: Record<string, string | null> } }>(
          `{ flight(id: "${UA60}") { arrival { scheduledOn actualOn scheduledIn estimatedIn actualIn } } }`,
        )
      ).data.flight.arrival;
    stub.on(`/flights/${UAL60_ID}`, flights(down));
    t.clock.set('2026-11-28T22:25:00Z');
    await t.poll();
    const taxiing = await arrival();
    expect(taxiing.actualOn).toMatch(/^2026-11-28T22:20:00/u);
    expect(taxiing.scheduledIn).not.toBeNull();
    expect(taxiing.estimatedIn).not.toBeNull();
    t.clock.set('2026-11-28T23:20:00Z');
    expect(await arrival()).toEqual({ ...taxiing, scheduledIn: null, estimatedIn: null });
  });

  it('keeps it in myFlights’ flights for a day after it landed, then past', async () => {
    stub.on(`/flights/${UAL60_ID}`, flights(down));
    t.clock.set('2026-11-28T22:25:00Z');
    await t.poll();
    expect((await mine()).flights.map((flight) => flight.id)).toEqual([UA60]);
    t.clock.set('2026-11-29T22:19:00Z');
    expect(await mine()).toEqual({ flights: [{ id: UA60 }], past: [] });
    t.clock.set('2026-11-29T22:21:00Z');
    expect(await mine()).toEqual({ flights: [], past: [{ id: UA60 }] });
  });
});
