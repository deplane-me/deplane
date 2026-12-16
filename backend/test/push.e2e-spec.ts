import { sql } from 'drizzle-orm';

import { Database } from '../src/core/database/index.js';
import { JobTasks } from '../src/jobs/tasks.service.js';
import { PushSender } from '../src/push/sender.service.js';
import { minutes } from '../src/time.js';
import { startApp, type TestApp } from './support/app.js';
import {
  ACTIVITY,
  ALERTS,
  IPAD,
  outbox,
  PHONE,
  pushStatus,
  register,
  reportActivity,
  send,
  serverId,
  STARTS,
  testNotification,
} from './support/push.js';
import { addFlight } from './support/queries.js';

// Devices and alerts end to end on the fake provider, to a local HTTP/2
// stand-in for APNs with a key it made (support/apns-stub.ts): registering,
// one alert for what an ingest found, retries, leases, a token APNs says is
// gone (PUSH-CONTRACT.md). The tests run the outbox's send jobs themselves,
// as the job worker would. live-activities.e2e-spec.ts has the activities.
const stub = await vi.hoisted(async () => {
  process.env.RATE_LIMIT_PER_MINUTE = '1000';
  const { startApnsStub } = await import('./support/apns-stub.js');
  return startApnsStub();
});

afterAll(async () => {
  await stub.stop();
});

const ALERT_ROWS = "kind = 'alert'";

/** sendTestNotification's answer for the phone. */
const tested = (sent: boolean, reason: string | null) => ({
  data: { sendTestNotification: { deviceId: PHONE, name: 'Dale’s iPhone', sent, reason } },
});

const removeDevice = (gql: TestApp['gql']) =>
  gql<{ removeDevice: boolean }>('mutation($d: ID!) { removeDevice(deviceId: $d) }', { d: PHONE });

describe('devices and alerts (e2e, fake provider, APNs stub)', () => {
  let t: TestApp;

  beforeEach(async () => {
    t = await startApp();
    stub.reset();
  });

  afterEach(async () => {
    await t.close();
  });

  /** AA 100, saved at 1 PM in New York and polled at 2:30, when it's cancelled. */
  async function cancelAa100() {
    t.clock.set('2026-11-27T17:00:00Z');
    await addFlight(t, 'AAL100-KJFK-2026-11-27');
    t.clock.set('2026-11-27T18:30:00Z');
    await t.poll();
  }

  describe('devices', () => {
    it('registers a device in the request’s data source, and moves it when asked from the other', async () => {
      expect((await pushStatus(t.gql)).data.pushStatus).toEqual({ device: null });
      const { data } = await register(t.gql, { startToken: STARTS, liveActivities: true });
      expect(data.registerDevice).toEqual({
        id: PHONE,
        name: 'Dale’s iPhone',
        environment: 'DEVELOPMENT',
        notifications: true,
        liveActivities: true,
        hasApnsToken: true,
        hasStartToken: true,
        updatedAt: '2026-11-27T20:00:00Z',
      });
      expect((await pushStatus(t.gql)).data.pushStatus.device).toMatchObject({ id: PHONE });
      expect((await pushStatus(t.preview)).data.pushStatus.device).toBeNull();
      await register(t.preview, { apnsToken: null });
      expect((await pushStatus(t.gql)).data.pushStatus.device).toBeNull();
      expect((await pushStatus(t.preview)).data.pushStatus.device).toEqual({
        id: PHONE,
        hasApnsToken: false,
        hasStartToken: false,
      });
    });

    it('takes a device off, in its data source only', async () => {
      await register(t.gql);
      expect((await removeDevice(t.preview)).data.removeDevice).toBe(false);
      expect((await removeDevice(t.gql)).data.removeDevice).toBe(true);
      expect((await removeDevice(t.gql)).data.removeDevice).toBe(false);
    });

    it('refuses a token or device id that isn’t what a phone gives, saying so', async () => {
      expect((await register(t.gql, { apnsToken: 'not a token' })).errors?.[0]).toMatchObject({
        message: 'The APNs token must be a relay handle, or hex as the phone gives it.',
        extensions: { code: 'BAD_INPUT' },
      });
      expect((await register(t.gql, { deviceId: 'a phone' })).errors?.[0]).toMatchObject({
        extensions: { code: 'BAD_INPUT' },
      });
    });

    it('says false for a Live Activity on a flight or device it doesn’t know', async () => {
      const shuttle = 'UAL2113-KSFO-2026-11-27';
      await register(t.gql);
      expect((await reportActivity(t.gql, shuttle)).data.registerLiveActivity).toBe(false);
      await addFlight(t, shuttle);
      expect((await reportActivity(t.gql, shuttle, ACTIVITY, IPAD)).data.registerLiveActivity).toBe(
        false,
      );
    });

    it('drops a Live Activity start token APNs refuses', async () => {
      stub.answer(STARTS, { status: 400, reason: 'BadDeviceToken' });
      await register(t.gql, { startToken: STARTS, liveActivities: true });
      // The 1 PM shuttle saved at noon: started at once.
      await addFlight(t, 'UAL2113-KSFO-2026-11-27');
      await send(t);
      expect((await pushStatus(t.gql)).data.pushStatus.device).toMatchObject({
        hasApnsToken: true,
        hasStartToken: false,
      });
    });

    it('sends a test notification now, says APNs’ reason when it isn’t sent, and refuses one it can’t try', async () => {
      const unknown = await testNotification(t.gql);
      expect(unknown.data).toBeNull();
      expect(unknown.errors?.[0]?.extensions.code).toBe('NOT_FOUND');
      await register(t.gql);
      expect(await testNotification(t.gql)).toEqual(tested(true, null));
      expect(stub.to(ALERTS)).toHaveLength(1);
      expect(stub.to(ALERTS)[0]).toMatchObject({
        signed: true,
        headers: { 'apns-push-type': 'alert', 'apns-topic': 'me.deplane.app' },
        body: { server: await serverId(t) },
      });
      stub.answer(ALERTS, { status: 410, reason: 'Unregistered' });
      const gone = await testNotification(t.gql);
      expect(gone).toEqual(tested(false, 'Unregistered'));
      // The token Apple said is gone was dropped: nothing to try now.
      const refused = await testNotification(t.gql);
      expect(refused.data).toBeNull();
      expect(refused.errors?.[0]).toMatchObject({
        message: 'This device has no notification token yet: allow notifications first.',
        extensions: { code: 'BAD_INPUT' },
        path: ['sendTestNotification'],
      });
    });
  });

  describe('alerts', () => {
    it('sends one alert per poll that found news, as the contract has it', async () => {
      await register(t.gql);
      // UA 2012 from Newark, saved 4 hours out; late and given a gate 3 hours before.
      t.clock.set('2026-11-27T18:00:00Z');
      await addFlight(t, 'UAL2012-KEWR-2026-11-27');
      await send(t);
      expect(stub.pushes).toEqual([]);
      t.clock.set('2026-11-27T19:30:00Z');
      await t.poll();
      // The alert, and the silent refresh any change makes (refresh.e2e-spec.ts).
      expect(await send(t)).toBe(2);
      const [first] = stub.alerts(ALERTS);
      expect(first?.signed).toBe(true);
      expect(first?.headers).toMatchObject({
        'apns-push-type': 'alert',
        'apns-topic': 'me.deplane.app',
        'apns-priority': '10',
        'apns-collapse-id': 'UAL2012-KEWR-2026-11-27',
      });
      // The runway estimates aren't told: the gate times say it.
      expect(first?.body).toEqual({
        aps: {
          alert: {
            title: 'UA 2012 · EWR to SFO',
            body: 'Departure gate C71. Departure now expected at 5:30 PM. Arrival now expected at 8:50 PM',
          },
          sound: 'default',
          'thread-id': 'UAL2012-KEWR-2026-11-27',
          'interruption-level': 'active',
        },
        flightId: 'UAL2012-KEWR-2026-11-27',
        server: await serverId(t),
      });
      // The gate moves an hour before: time-sensitive.
      t.clock.set('2026-11-27T21:10:00Z');
      await t.poll();
      await send(t);
      expect(stub.alerts(ALERTS)[1]?.body.aps).toMatchObject({
        alert: { title: 'UA 2012 · EWR to SFO', body: 'Gate changed from C71 to C93' },
        'interruption-level': 'time-sensitive',
      });
      // Nothing new: nothing sent.
      t.clock.advance(minutes(15));
      await t.poll();
      expect(await send(t)).toBe(0);
    });

    it('sends no alert to a device with notifications off, only the silent refresh', async () => {
      await register(t.gql, { notifications: false });
      await cancelAa100();
      expect(await send(t)).toBe(1);
      expect(stub.alerts(ALERTS)).toEqual([]);
      expect(stub.refreshes(ALERTS)).toHaveLength(1);
    });

    it('retries what APNs fails with a backoff, and sends it once', async () => {
      await register(t.gql);
      stub.answer(ALERTS, { status: 503, reason: 'ServiceUnavailable' });
      await cancelAa100();
      // The alert first (APNs fails it), then its refresh.
      expect(await send(t)).toBe(2);
      expect(await outbox(t, ALERT_ROWS)).toEqual([
        { kind: 'alert', status: 'pending', attempts: 1, token: ALERTS },
      ]);
      // Not again until its backoff (30 seconds) is up.
      expect(await send(t)).toBe(0);
      t.clock.advance(31_000);
      expect(await send(t)).toBe(1);
      expect(await outbox(t, ALERT_ROWS)).toEqual([
        { kind: 'alert', status: 'sent', attempts: 2, token: ALERTS },
      ]);
      expect(stub.alerts(ALERTS).map((push) => push.body.aps.alert)).toEqual([
        { title: 'AA 100 · JFK to LHR', body: 'Cancelled' },
        { title: 'AA 100 · JFK to LHR', body: 'Cancelled' },
      ]);
      expect(await send(t)).toBe(0);
    });

    it('gives up a push APNs refuses for good, and clears done ones after a week', async () => {
      await register(t.gql);
      stub.answer(ALERTS, { status: 400, reason: 'BadTopic' });
      await cancelAa100();
      await send(t);
      expect(await outbox(t)).toEqual([
        { kind: 'alert', status: 'failed', attempts: 1, token: ALERTS },
        { kind: 'refresh', status: 'sent', attempts: 1, token: ALERTS },
      ]);
      // The device keeps its token: it wasn't the token's fault.
      expect((await pushStatus(t.gql)).data.pushStatus.device).toMatchObject({
        hasApnsToken: true,
      });
      await t.app.get(PushSender).sweep();
      expect(await outbox(t)).toHaveLength(2);
      t.clock.advance(minutes(7 * 24 * 60 + 1));
      await t.app.get(PushSender).sweep();
      expect(await outbox(t)).toEqual([]);
    });

    it('sends a push a stopped worker had claimed, once its lease is up', async () => {
      await register(t.gql);
      await cancelAa100();
      // As a worker that claimed it and stopped would leave it.
      await t.app
        .get(Database)
        .db.execute(
          sql`update push_outbox set next_attempt_at = next_attempt_at + interval '2 minutes'`,
        );
      expect(await send(t)).toBe(0);
      t.clock.advance(minutes(2));
      expect(await send(t)).toBe(2);
      expect(stub.alerts(ALERTS)).toHaveLength(1);
    });

    it('sends a push written without its job (by a pod on older code) once the tidy gives it one', async () => {
      await register(t.gql);
      await cancelAa100();
      await t.app.get(Database).db.execute(sql`truncate graphile_worker._private_jobs`);
      expect(await send(t)).toBe(0);
      await t.app.get(JobTasks).tidy();
      expect(await send(t)).toBe(2);
      await t.app.get(JobTasks).tidy();
      expect(await send(t)).toBe(0);
      expect(stub.alerts(ALERTS)).toHaveLength(1);
    });

    it('drops a token APNs says is gone, and sends it nothing more', async () => {
      await register(t.gql);
      stub.answer(ALERTS, { status: 410, reason: 'Unregistered' });
      await cancelAa100();
      await send(t);
      // The refresh waiting for the same token goes with it.
      expect(await outbox(t)).toEqual([
        { kind: 'alert', status: 'dropped', attempts: 1, token: ALERTS },
        { kind: 'refresh', status: 'dropped', attempts: 0, token: ALERTS },
      ]);
      expect((await pushStatus(t.gql)).data.pushStatus.device).toMatchObject({
        hasApnsToken: false,
      });
    });
  });
});
