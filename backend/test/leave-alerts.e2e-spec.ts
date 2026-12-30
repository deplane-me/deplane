import { sql } from 'drizzle-orm';

import { Database } from '../src/core/database/index.js';
import { startApp, type TestApp } from './support/app.js';
import {
  alertDue,
  alertsDevice,
  LEAVE,
  PLAN,
  planned,
  planOf,
  setPlan,
  TOMORROW,
} from './support/leave-by.js';
import { ALERTS, hex, IPAD, outbox, register, send } from './support/push.js';
import { addFlight } from './support/queries.js';

// "Leave now" end to end on the fake provider, to the local APNs stub
// (docs/PUSH-CONTRACT.md, "Leave by"): the one alert at the time to leave, and
// `alertsDevice`, which must say what the server will really do. The tests run
// the minute's job and send the outbox themselves, as the worker's timers would.
const stub = await vi.hoisted(async () => {
  process.env.RATE_LIMIT_PER_MINUTE = '1000';
  const { startApnsStub } = await import('./support/apns-stub.js');
  return startApnsStub();
});

afterAll(async () => {
  await stub.stop();
});

describe('the leave alert (e2e, fake provider, APNs stub)', () => {
  let t: TestApp;

  beforeEach(async () => {
    t = await startApp();
    stub.reset();
  });

  afterEach(async () => {
    await t.close();
  });

  const run = (query: ReturnType<typeof sql>) => t.app.get(Database).db.execute(query);

  const estimate = (out: string) =>
    run(
      sql`update flight_state set estimated_out = ${out} where scheduled_out = '2026-11-28T22:05:00Z'`,
    );

  it('goes to each device at the time to leave, once', async () => {
    await register(t.gql, { deviceId: IPAD, apnsToken: hex('f1') });
    await planned(t);
    const calls = await t.calls();
    t.clock.set('2026-11-28T20:04:59Z');
    expect(await alertDue(t)).toBe(0);
    t.clock.set(LEAVE);
    expect(await alertDue(t)).toBe(2);
    expect(await alertDue(t)).toBe(0);
    await send(t);
    const [alert] = stub.to(ALERTS);
    expect(alert?.headers).toMatchObject({
      'apns-push-type': 'alert',
      'apns-priority': '10',
      'apns-collapse-id': `leave-${TOMORROW}`,
    });
    expect(alert?.body).toMatchObject({
      aps: {
        alert: {
          title: 'Leave now for EWR',
          body: 'UA 2012 departs 5:05 PM · 45 min drive, checked 24 hr ago',
        },
        'thread-id': TOMORROW,
        'interruption-level': 'time-sensitive',
      },
      flightId: TOMORROW,
    });
    expect(stub.to(hex('f1'))).toHaveLength(1);
    expect(await alertsDevice(t.gql)).toBe(true);
    expect(await t.calls()).toBe(calls);
  });

  it('never goes twice, whatever the plan becomes after', async () => {
    await planned(t);
    t.clock.set(LEAVE);
    expect(await alertDue(t)).toBe(1);
    await send(t);
    await setPlan(t.gql, { ...PLAN, minutesBefore: 60 });
    expect(await planOf(t.gql)).toMatchObject({
      leaveAt: '2026-11-28T21:05:00Z',
      alertsDevice: true,
    });
    t.clock.set('2026-11-28T21:05:00Z');
    expect(await alertDue(t)).toBe(0);
    // Nor for the flight removed and saved again.
    await t.gql(`mutation { removeFlight(id: "${TOMORROW}") }`);
    await addFlight(t, TOMORROW);
    await setPlan(t.gql, { ...PLAN, minutesBefore: 60 });
    expect(await alertDue(t)).toBe(0);
    expect(stub.alerts(ALERTS)).toHaveLength(1);
  });

  it('comes sooner for a flight leaving early, and no later for a delay', async () => {
    await planned(t);
    await estimate('2026-11-28T23:30:00Z');
    expect(await planOf(t.gql)).toMatchObject({ leaveAt: LEAVE });
    await estimate('2026-11-28T21:50:00Z');
    expect(await planOf(t.gql)).toMatchObject({ leaveAt: '2026-11-28T19:50:00Z' });
    t.clock.set('2026-11-28T19:50:00Z');
    expect(await alertDue(t)).toBe(1);
    await send(t);
    expect(JSON.stringify(stub.to(ALERTS)[0]?.body)).toContain('departs 4:50 PM');
  });

  it('still goes, once, when the flight jumps so much earlier that the time to leave is gone', async () => {
    await planned(t);
    t.clock.set('2026-11-28T19:45:00Z');
    expect(await alertDue(t)).toBe(0);
    // 40 minutes earlier: the time to leave was 20 minutes ago.
    await estimate('2026-11-28T21:25:00Z');
    expect(await planOf(t.gql)).toMatchObject({
      leaveAt: '2026-11-28T19:25:00Z',
      alertsDevice: true,
    });
    expect(await alertDue(t)).toBe(1);
    await send(t);
    expect(await alertsDevice(t.gql)).toBe(true);
    t.clock.set(LEAVE);
    expect(await alertDue(t)).toBe(0);
    expect(stub.alerts(ALERTS)).toHaveLength(1);
    const { rows } = await run(
      sql`select detail->'minutesLate' as late, detail->'minutesEarlier' as earlier from audit_events where kind = 'push.queued'`,
    );
    expect(rows).toEqual([{ late: 20, earlier: 40 }]);
  });

  it('doesn’t go for one leaving earlier past 15 minutes after the schedule’s time to leave', async () => {
    await planned(t);
    await estimate('2026-11-28T21:25:00Z');
    t.clock.set('2026-11-28T20:20:01Z');
    expect(await alertsDevice(t.gql)).toBe(false);
    expect(await alertDue(t)).toBe(0);
    t.clock.set('2026-11-28T20:20:00Z');
    expect(await alertsDevice(t.gql)).toBe(true);
    expect(await alertDue(t)).toBe(1);
  });

  it('goes up to 15 minutes late, and then not at all', async () => {
    await planned(t);
    t.clock.set('2026-11-28T20:20:01Z');
    expect(await alertDue(t)).toBe(0);
    expect(await alertsDevice(t.gql)).toBe(false);
    t.clock.set('2026-11-28T20:20:00Z');
    expect(await alertsDevice(t.gql)).toBe(true);
    expect(await alertDue(t)).toBe(1);
  });

  it.each(['departed', 'cancelled', 'diverted'])('isn’t for a flight %s', async (phase) => {
    await planned(t);
    await run(
      sql`update flight_state set phase = ${phase} where scheduled_out = '2026-11-28T22:05:00Z'`,
    );
    t.clock.set(LEAVE);
    expect(await alertsDevice(t.gql)).toBe(false);
    expect(await alertDue(t)).toBe(0);
  });

  it('isn’t for a plan that was cleared', async () => {
    await planned(t);
    await setPlan(t.gql, null);
    t.clock.set(LEAVE);
    expect(await alertDue(t)).toBe(0);
  });

  it('is given up, and says so, once it’s been tried for 15 minutes', async () => {
    await planned(t);
    stub.answer(ALERTS, ...Array.from({ length: 12 }, () => ({ status: 503 })));
    t.clock.set(LEAVE);
    expect(await alertDue(t)).toBe(1);
    for (let minute = 0; minute <= 40; minute += 1) {
      t.clock.set(new Date(Date.parse(LEAVE) + minute * 60_000).toISOString());
      await send(t);
    }
    const rows = await outbox(t, "kind = 'leave'");
    expect(rows.map((row) => row.status)).toEqual(['failed']);
    expect(stub.to(ALERTS).length).toBeLessThan(8);
    expect(await alertsDevice(t.gql)).toBe(false);
  });

  it('leaves the travel time out of the audit trail', async () => {
    await planned(t);
    t.clock.set(LEAVE);
    await alertDue(t);
    await send(t);
    const { rows } = await run(sql`select summary, detail::text as detail from audit_events`);
    const trail = JSON.stringify(rows);
    expect(trail).toContain('Leave now for EWR');
    expect(trail).not.toMatch(/45 min|drive/u);
  });

  it('works in the preview, apart from the live flights', async () => {
    await register(t.preview);
    await t.preview('mutation($id: ID!) { addFlight(id: $id) { id } }', { id: TOMORROW });
    await setPlan(t.preview, PLAN);
    expect(await alertsDevice(t.preview)).toBe(true);
    expect(await planOf(t.gql)).toBeUndefined();
    t.clock.set(LEAVE);
    expect(await alertDue(t, 'live')).toBe(0);
    expect(await alertDue(t, 'preview')).toBe(1);
  });

  it('isn’t promised to a device it can’t send to, nor sent', async () => {
    await addFlight(t, TOMORROW);
    await setPlan(t.gql, PLAN);
    // Never registered here.
    expect(await alertsDevice(t.gql)).toBe(false);
    expect(await alertsDevice(t.gql, 'x')).toBe(false);
    const cannot: Record<string, unknown>[] = [
      { notifications: false },
      { apnsToken: null },
      { topic: 'com.example.other' },
      // A relay's handle: Apple takes only its own tokens.
      { apnsToken: `dh1.${'a'.repeat(60)}` },
    ];
    t.clock.set(LEAVE);
    for (const device of cannot) {
      await register(t.gql, device);
      expect(await alertsDevice(t.gql)).toBe(false);
      expect(await alertDue(t)).toBe(0);
    }
    // One it can, inside the window: it goes.
    await register(t.gql);
    expect(await alertsDevice(t.gql)).toBe(true);
    expect(await alertDue(t)).toBe(1);
  });

  it('is no longer promised once Apple refuses it', async () => {
    await planned(t);
    t.clock.set(LEAVE);
    expect(await alertsDevice(t.gql)).toBe(true);
    expect(await alertDue(t)).toBe(1);
    expect(await alertsDevice(t.gql)).toBe(true);
    stub.answer(ALERTS, { status: 410, reason: 'Unregistered' });
    await send(t);
    expect(await alertsDevice(t.gql)).toBe(false);
  });
});
