import { sql } from 'drizzle-orm';

import { Database } from '../src/core/database/index.js';
import { minutes } from '../src/time.js';
import { startApp, type TestApp } from './support/app.js';
import {
  ACTIVITY,
  outbox,
  redrawDue,
  register,
  reportActivity,
  send,
  STARTS,
  stateOf,
} from './support/push.js';
import { addFlight } from './support/queries.js';

// A Live Activity redrawn in the air (push/redraw.service.ts), end to end on
// the fake provider, to the local APNs stub: in cruise, with the next poll
// hours off, the same state goes again every 10 minutes nothing else does,
// at priority 5, asking FlightAware nothing, so iOS draws it again and its
// progress bar moves on; and before it leaves, as its card changes by itself
// (push/card-moments.ts). The test runs the minute's job itself.
const stub = await vi.hoisted(async () => {
  process.env.RATE_LIMIT_PER_MINUTE = '1000';
  const { startApnsStub } = await import('./support/apns-stub.js');
  return startApnsStub();
});

afterAll(async () => {
  await stub.stop();
});

// DL 671, New York to Los Angeles, leaves at 8 AM (13:00Z), lands about 19:07Z.
const CROSSING = 'DAL671-KJFK-2026-11-27';
const seconds = (iso: string) => Date.parse(iso) / 1000;

/** The redraw job each minute from the clock's next minute for `count`, sending what it wrote: how many each wrote. */
async function everyMinute(t: TestApp, count: number): Promise<number[]> {
  const written: number[] = [];
  const from = t.clock.now().getTime();
  for (let minute = 1; minute <= count; minute += 1) {
    t.clock.set(new Date(from + minutes(minute)));
    written.push(await redrawDue(t));
    await send(t);
  }
  return written;
}

/** The minutes (of `count`) in which a redraw was written: 1 for the first. */
const whenWritten = (written: number[]) =>
  written.flatMap((each, index) => (each > 0 ? [index + 1] : []));

describe('Live Activities redrawn in the air (e2e, fake provider, APNs stub)', () => {
  let t: TestApp;

  beforeEach(async () => {
    t = await startApp('2026-11-27T12:00:00Z');
    stub.reset();
    await register(t.gql, { startToken: STARTS, liveActivities: true });
    await addFlight(t, CROSSING);
    await reportActivity(t.gql, CROSSING);
    await send(t);
  });

  afterEach(async () => {
    await t.close();
  });

  it('redraws it on the ground only as its card changes: boarding, then the doors', async () => {
    // Leaves at 8 AM, a long flight: boards at 7:10, doors at 7:40.
    expect(whenWritten(await everyMinute(t, 55))).toEqual([10, 40]);
  });

  it('redraws it every 10 minutes nothing else goes, quietly, asking FlightAware nothing', async () => {
    t.clock.set('2026-11-27T13:40:00Z');
    expect(await t.poll()).toBe(1);
    await send(t);
    const polled = stub.to(ACTIVITY).at(-1);
    expect(stateOf(polled)).toMatchObject({ airborne: true, landed: false });
    // Its next poll is halfway, at 11:11 New York time: two and a half hours on.
    const next = await t.app
      .get(Database)
      .db.execute<{ at: string }>(sql`select next_poll_at as at from tracking`);
    expect(next.rows.map((row) => new Date(row.at).toISOString())).toEqual([
      '2026-11-27T16:11:00.000Z',
    ]);
    stub.reset();
    const calls = await t.calls();
    // 10 minutes after the poll's update, and every 10 after that.
    expect(whenWritten(await everyMinute(t, 40))).toEqual([10, 20, 30, 40]);
    expect(await t.calls()).toBe(calls);
    const pushes = stub.to(ACTIVITY);
    expect(pushes.map((push) => push.body.aps.timestamp)).toEqual(
      ['13:50', '14:00', '14:10', '14:20'].map((at) => seconds(`2026-11-27T${at}:00Z`)),
    );
    for (const push of pushes) {
      expect(push.headers).toMatchObject({
        'apns-priority': '5',
        'apns-push-type': 'liveactivity',
      });
      expect(push.body.aps.event).toBe('update');
      // What it shows is as the poll left it, observedAt and all.
      expect(stateOf(push)).toEqual(stateOf(polled));
      // Stale 15 minutes after it's sent, not the next poll and 15.
      expect(push.body.aps['stale-date']).toBe(Number(push.body.aps.timestamp) + 15 * 60);
    }
    const redraws = await outbox(t, "kind = 'redraw'");
    expect(redraws.map((row) => row.status)).toEqual(['sent', 'sent', 'sent', 'sent']);
  });

  it('puts the next redraw off 10 minutes from a poll’s update, and stops once it’s down', async () => {
    t.clock.set('2026-11-27T16:11:00Z');
    expect(await t.poll()).toBe(1);
    await send(t);
    expect(whenWritten(await everyMinute(t, 12))).toEqual([10]);
    // Down: polls keep it up to date to the gate, and nothing is redrawn.
    t.clock.set('2026-11-27T19:20:00Z');
    expect(await t.poll()).toBe(1);
    await send(t);
    expect(stateOf(stub.to(ACTIVITY).at(-1))).toMatchObject({ landed: true });
    expect(whenWritten(await everyMinute(t, 15))).toEqual([]);
  });
});
