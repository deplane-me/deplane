import { sql } from 'drizzle-orm';

import { Database } from '../src/core/database/index.js';
import { CheckinReminder } from '../src/push/checkin.service.js';
import { startApp, type TestApp } from './support/app.js';
import { ALERTS, hex, IPAD, outbox, PHONE, register, send } from './support/push.js';
import { addFlight } from './support/queries.js';

// Check-in reminders end to end on the fake provider, to the local APNs stub
// (support/apns-stub.ts): one alert per saved flight per device, 5 minutes
// before check-in opens a day before it's booked to leave (PUSH-CONTRACT.md,
// "Check-in reminders"). The tests run the minute's job and send the outbox
// themselves, as the worker's timers would.
const stub = await vi.hoisted(async () => {
  process.env.RATE_LIMIT_PER_MINUTE = '1000';
  const { startApnsStub } = await import('./support/apns-stub.js');
  return startApnsStub();
});

afterAll(async () => {
  await stub.stop();
});

// Tomorrow's UA 2012, Newark to San Francisco: booked out at 5:05 PM in Newark (22:05 UTC).
const TOMORROW = 'UAL2012-KEWR-2026-11-28';

const remindDue = (t: TestApp) => t.app.get(CheckinReminder).remindDue();

describe('check-in reminders (e2e, fake provider, APNs stub)', () => {
  let t: TestApp;

  beforeEach(async () => {
    t = await startApp();
    stub.reset();
  });

  afterEach(async () => {
    await t.close();
  });

  const trail = async (kind: string) =>
    (
      await t.app
        .get(Database)
        .db.execute<{ summary: string }>(
          sql`select summary from audit_events where kind = ${kind} order by id`,
        )
    ).rows.map((row) => row.summary);

  it('sends one per device 5 minutes before check-in opens, and never again', async () => {
    await register(t.gql);
    await register(t.gql, { deviceId: IPAD, apnsToken: hex('f1') });
    await addFlight(t, TOMORROW);
    // 26 hours before: not yet.
    expect(await remindDue(t)).toBe(0);
    t.clock.set('2026-11-27T22:00:00Z');
    expect(await remindDue(t)).toBe(2);
    expect(await remindDue(t)).toBe(0);
    await send(t);
    const [alert] = stub.to(ALERTS);
    expect(alert?.headers).toMatchObject({ 'apns-push-type': 'alert', 'apns-priority': '10' });
    expect(alert?.body).toMatchObject({
      aps: {
        alert: {
          title: 'UA 2012 · EWR to SFO',
          body: 'Check-in opens in 5 minutes. Departs 5:05 PM, in 24 hours.',
        },
        'thread-id': TOMORROW,
        'interruption-level': 'active',
      },
      flightId: TOMORROW,
    });
    expect(stub.to(hex('f1'))).toHaveLength(1);
    expect((await outbox(t, "kind = 'checkin'")).map((row) => row.status)).toEqual([
      'sent',
      'sent',
    ]);
    // Later in the window: still once.
    t.clock.set('2026-11-28T12:00:00Z');
    expect(await remindDue(t)).toBe(0);
    expect(await trail('push.queued')).toEqual(
      expect.arrayContaining([expect.stringMatching(/^Check-in reminder to a1a1a1a1: /u)]),
    );
  });

  it('sends one at once for a flight saved inside the window, but not within 3 hours', async () => {
    await register(t.gql);
    t.clock.set('2026-11-28T10:00:00Z');
    await addFlight(t, TOMORROW);
    expect(await remindDue(t)).toBe(1);
    await send(t);
    expect(JSON.stringify(stub.to(ALERTS)[0]?.body)).toMatch(
      /"Check-in is open. Departs .+, in 1\d hours\./u,
    );
    await t.close();
    t = await startApp('2026-11-28T19:30:00Z');
    await register(t.gql);
    await addFlight(t, TOMORROW);
    expect(await remindDue(t)).toBe(0);
  });

  it('isn’t for a flight tracked for a friend', async () => {
    await register(t.gql);
    await addFlight(t, TOMORROW);
    await t.gql(`mutation { setFlightForFriend(id: "${TOMORROW}", forFriend: true) { id } }`);
    t.clock.set('2026-11-27T22:00:00Z');
    expect(await remindDue(t)).toBe(0);
  });

  it('respects the device’s switches, and says why once', async () => {
    await register(t.gql, { notifications: false });
    await addFlight(t, TOMORROW);
    t.clock.set('2026-11-27T22:00:00Z');
    expect(await remindDue(t)).toBe(0);
    expect(await remindDue(t)).toBe(0);
    expect(await trail('push.skipped')).toEqual([
      `No checkin to ${PHONE.slice(0, 8)}: notifications are off on this device`,
    ]);
    // Turned on inside the window: it goes.
    await register(t.gql);
    expect(await remindDue(t)).toBe(1);
  });
});
