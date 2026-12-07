import { sql } from 'drizzle-orm';

import { Database } from '../src/core/database/index.js';
import { SILENCED } from '../src/push/outbox.js';
import { minutes } from '../src/time.js';
import { startApp, type TestApp } from './support/app.js';
import {
  ACTIVITY,
  ALERTS,
  outbox,
  PHONE,
  register,
  reportActivity,
  send,
  startDue,
  STARTS,
} from './support/push.js';
import { addFlight } from './support/queries.js';

// A device's `notify` (SERVERS-CONTRACT.md, "Only the selected server
// notifies"): off, this server sends it nothing at all, whatever its
// switches say: no alert, no push-to-start, no Live Activity update or end.
// Set by registerDevice's `notify` or setDeviceNotify, to the APNs stub.
const stub = await vi.hoisted(async () => {
  process.env.RATE_LIMIT_PER_MINUTE = '1000';
  const { startApnsStub } = await import('./support/apns-stub.js');
  return startApnsStub();
});

afterAll(async () => {
  await stub.stop();
});

const SHUTTLE = 'UAL2113-KSFO-2026-11-27';

const setNotify = (gql: TestApp['gql'], notify: boolean, deviceId = PHONE) =>
  gql<{ setDeviceNotify: { id: string; notify: boolean } | null }>(
    'mutation($d: ID!, $n: Boolean!) { setDeviceNotify(deviceId: $d, notify: $n) { id notify } }',
    { d: deviceId, n: notify },
  );

describe('notify (e2e, fake provider, APNs stub)', () => {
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
        .db.execute<{ summary: string; detail: Record<string, unknown> }>(
          sql`select summary, detail from audit_events where kind = ${kind} order by id`,
        )
    ).rows;

  /** AA 100, saved at 1 PM in New York and polled at 2:30, when it's cancelled: news. */
  async function cancelAa100() {
    t.clock.set('2026-11-27T17:00:00Z');
    await addFlight(t, 'AAL100-KJFK-2026-11-27');
    t.clock.set('2026-11-27T18:30:00Z');
    await t.poll();
  }

  it('is on for a device registered without it, and kept when it registers again without it', async () => {
    expect((await register(t.gql)).data.registerDevice).toMatchObject({ id: PHONE });
    expect((await setNotify(t.gql, false)).data.setDeviceNotify).toEqual({
      id: PHONE,
      notify: false,
    });
    await register(t.gql);
    const status = await t.gql<{ pushStatus: { device: { notify: boolean } } }>(
      'query($d: ID!) { pushStatus(deviceId: $d) { device { notify } } }',
      { d: PHONE },
    );
    expect(status.data.pushStatus.device.notify).toBe(false);
    await register(t.gql, { notify: true });
    expect(
      (
        await t.gql(`query($d: ID!) { pushStatus(deviceId: $d) { device { notify } } }`, {
          d: PHONE,
        })
      ).data,
    ).toEqual({
      pushStatus: { device: { notify: true } },
    });
  });

  it('says null for a device it doesn’t know', async () => {
    expect((await setNotify(t.gql, false)).data.setDeviceNotify).toBeNull();
  });

  it('sends no alert to a silenced device, saying why', async () => {
    await register(t.gql, { notify: false });
    await cancelAa100();
    expect(await send(t)).toBe(0);
    expect(stub.to(ALERTS)).toEqual([]);
    expect(await outbox(t)).toEqual([]);
    const skipped = await trail('push.skipped');
    expect(skipped.map((each) => each.detail.reason)).toContain(SILENCED);
  });

  it('cancels what was waiting when silenced, and alerts again once notified', async () => {
    await register(t.gql);
    await cancelAa100();
    expect(await outbox(t)).toEqual([
      expect.objectContaining({ kind: 'alert', status: 'pending' }),
      expect.objectContaining({ kind: 'refresh', status: 'pending' }),
    ]);
    await setNotify(t.gql, false);
    expect(await outbox(t)).toEqual([
      expect.objectContaining({ kind: 'alert', status: 'cancelled' }),
      expect.objectContaining({ kind: 'refresh', status: 'cancelled' }),
    ]);
    expect(await send(t)).toBe(0);
    expect(stub.to(ALERTS)).toEqual([]);
    // Again: nothing changes, nothing is recorded.
    await setNotify(t.gql, false);
    await setNotify(t.gql, true);
    const events = await trail('device.notify');
    expect(events.map((each) => each.detail)).toEqual([
      { notify: false, cancelled: [expect.any(Number), expect.any(Number)] },
      { notify: true, cancelled: [] },
    ]);
    expect(events[0]?.summary).toMatch(/silenced: this server sends it nothing/u);
  });

  it('starts no Live Activity on a silenced device, and starts it once notified again', async () => {
    await register(t.gql, { startToken: STARTS, liveActivities: true, notify: false });
    await addFlight(t, SHUTTLE);
    expect(await startDue(t)).toBe(0);
    expect(await outbox(t)).toEqual([]);
    const skipped = await trail('push.skipped');
    expect(skipped.map((each) => each.detail.reason)).toContain(SILENCED);
    // Notified again: what's in the window starts now.
    await setNotify(t.gql, true);
    await send(t);
    expect(stub.events(STARTS)).toEqual(['start']);
  });

  it('sends a silenced device’s Live Activity no update or end', async () => {
    await register(t.gql, { apnsToken: null, startToken: STARTS, liveActivities: true });
    await addFlight(t, SHUTTLE);
    await send(t);
    expect((await reportActivity(t.gql, SHUTTLE)).data.registerLiveActivity).toBe(true);
    await setNotify(t.gql, false);
    // An hour and more of polls, to the gate: nothing goes to the activity.
    for (let step = 0; step < 40; step += 1) {
      t.clock.advance(minutes(5));
      await t.poll();
      await send(t);
    }
    expect(stub.events(ACTIVITY)).toEqual([]);
    expect(await outbox(t, `token = '${ACTIVITY}'`)).toEqual([]);
    const skipped = await trail('push.skipped');
    expect(skipped.filter((each) => each.detail.reason === SILENCED).length).toBeGreaterThan(0);
  });
});
