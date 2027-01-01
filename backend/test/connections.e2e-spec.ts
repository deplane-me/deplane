import { sql } from 'drizzle-orm';

import { Database } from '../src/core/database/index.js';
import { minutes } from '../src/time.js';
import { startApp, type TestApp } from './support/app.js';
import { ACTIVITY, register, reportActivity, send, STARTS, stateOf } from './support/push.js';
import { addFlight } from './support/queries.js';

// A Live Activity's connection end to end on the fake provider, to the local
// APNs stub (support/apns-stub.ts): the next saved flight out of where it
// lands, in its content state, and the activity told when that flight is
// saved, polled or taken off, from stored state alone (PUSH-CONTRACT.md).
const stub = await vi.hoisted(async () => {
  process.env.RATE_LIMIT_PER_MINUTE = '1000';
  const { startApnsStub } = await import('./support/apns-stub.js');
  return startApnsStub();
});

afterAll(async () => {
  await stub.stop();
});

/** San Francisco to Los Angeles at 1 PM, landing 2:25 PM: started at once when saved at noon. */
const SHUTTLE = 'UAL2113-KSFO-2026-11-27';
/** Out of LAX at 5:30 PM, three hours after the shuttle lands there. */
const ONWARD = 'UAL1176-KLAX-2026-11-27';
const seconds = (iso: string) => Date.parse(iso) / 1000;

describe('a Live Activity’s connection (e2e, fake provider, APNs stub)', () => {
  let t: TestApp;

  beforeEach(async () => {
    t = await startApp();
    stub.reset();
    await register(t.gql, { startToken: STARTS, liveActivities: true });
    await addFlight(t, SHUTTLE);
    await reportActivity(t.gql, SHUTTLE);
    await send(t);
    stub.reset();
  });

  afterEach(async () => {
    await t.close();
  });

  it('is told at once when the next flight is saved, asking the provider nothing more', async () => {
    const calls = await t.calls();
    await addFlight(t, ONWARD);
    await send(t);
    expect(stub.events(ACTIVITY)).toEqual(['update']);
    const [update] = stub.to(ACTIVITY);
    expect(update?.headers['apns-priority']).toBe('10');
    expect(stateOf(update).connection).toEqual({
      name: 'UA 1176',
      destination: 'SFO',
      // Not given yet, 5½ hours out.
      gate: null,
      terminal: '7',
      departs: seconds('2026-11-28T01:30:00Z'),
      departsScheduled: seconds('2026-11-28T01:30:00Z'),
      verdict: 'SAFE',
      flightId: 'UAL1176-KLAX-2026-11-27',
      airlineIcao: 'UAL',
      arrives: seconds('2026-11-28T02:55:00Z'),
      arrivesScheduled: seconds('2026-11-28T02:55:00Z'),
      arrivalTerminal: '3',
      arrivalTimeZone: 'America/Los_Angeles',
    });
    // Saving it asked about it alone, nothing about the shuttle.
    expect(await t.calls()).toBeLessThanOrEqual(calls + 2);
  });

  it('is looked at again when the next flight is polled, and sent only if it changed', async () => {
    await addFlight(t, ONWARD);
    await send(t);
    stub.reset();
    t.clock.advance(minutes(65));
    expect(await t.poll()).toBe(2);
    await send(t);
    const updates = stub.to(ACTIVITY);
    expect(updates.length).toBeGreaterThan(0);
    for (const update of updates) {
      expect(stateOf(update).connection).toMatchObject({ name: 'UA 1176' });
    }
    // The onward flight's ingest looked at the shuttle's activity.
    const looked = await t.app.get(Database).db.execute<{ kind: string }>(
      sql`select a.kind from audit_events a
        join audit_events i on i.id = a.cause_id and i.kind = 'ingest'
        join flight_legs onward on onward.id = i.leg_id and onward.flight_number = '1176'
        join flight_legs shuttle on shuttle.id = a.leg_id and shuttle.flight_number = '2113'
        where a.kind in ('push.skipped', 'push.queued')`,
    );
    expect(looked.rows.length).toBeGreaterThan(0);
  });

  it('is never a flight saved for a friend, and goes when the next one becomes one', async () => {
    await addFlight(t, ONWARD);
    await send(t);
    stub.reset();
    await t.gql(`mutation { setFlightForFriend(id: "${ONWARD}", forFriend: true) { id } }`);
    await send(t);
    expect(stub.events(ACTIVITY)).toEqual(['update']);
    expect(stateOf(stub.to(ACTIVITY)[0])).not.toHaveProperty('connection');
  });

  it('is gone, at once, when the next flight is taken off', async () => {
    await addFlight(t, ONWARD);
    await send(t);
    stub.reset();
    await t.gql(`mutation { removeFlight(id: "${ONWARD}") }`);
    await send(t);
    expect(stub.events(ACTIVITY)).toEqual(['update']);
    const [update] = stub.to(ACTIVITY);
    expect(update?.headers['apns-priority']).toBe('10');
    expect(stateOf(update)).not.toHaveProperty('connection');
  });
});
