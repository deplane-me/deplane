import { startApp, type TestApp } from './support/app.js';
import {
  ALERTS,
  hex,
  IPAD,
  outbox,
  PHONE,
  pushStatus,
  register,
  send,
  serverId,
  testNotification,
} from './support/push.js';
import { addFlight } from './support/queries.js';

// PUSH=relay end to end: the same pushes as with a key of our own, POSTed to
// a stand-in for the push relay (support/relay-stub.ts) instead of APNs, and
// its answers read as APNs' are: sent, a token gone, tried again, refused.
// pushSettings reads its /health.
const stub = await vi.hoisted(async () => {
  process.env.RATE_LIMIT_PER_MINUTE = '1000';
  const { startRelayStub } = await import('./support/relay-stub.js');
  return startRelayStub();
});

afterAll(async () => {
  await stub.stop();
});

const OFF = '2b3c4d5e-6f70-4b1c-9d2e-3f4a5b6c7d8e';
const QUIET = '3c4d5e6f-7081-4c2d-8e3f-4a5b6c7d8e9f';

const SETTINGS = `{ pushSettings { mode topic relayUrl ours relay { reachable servesTopic topics version error } } }`;

describe('pushes through a push relay (e2e, PUSH=relay)', () => {
  let t: TestApp;

  beforeEach(async () => {
    t = await startApp();
    stub.reset();
  });

  afterEach(async () => {
    await t.close();
  });

  it('says it pushes through the relay, and whether the relay serves its topic', async () => {
    const registration = await t.gql<{ pushRegistration: { tokens: string } }>(
      '{ pushRegistration { tokens } }',
    );
    expect(registration.data.pushRegistration.tokens).not.toBe('NONE');
    const { data } = await t.gql<{ pushSettings: unknown }>(SETTINGS);
    expect(data.pushSettings).toEqual({
      mode: 'RELAY',
      topic: 'me.deplane.app',
      relayUrl: `${stub.url}/`,
      ours: false,
      relay: {
        reachable: true,
        servesTopic: true,
        topics: ['me.deplane.app'],
        version: '7-abc1234',
        error: null,
      },
    });
    stub.topics = ['com.example.theirs'];
    const other = await t.gql<{ pushSettings: { relay: unknown } }>(SETTINGS);
    expect(other.data.pushSettings.relay).toMatchObject({
      reachable: true,
      servesTopic: false,
      topics: ['com.example.theirs'],
    });
  });

  it('sends a test notification through the relay, and drops a token Apple says is gone', async () => {
    await register(t.gql);
    expect((await testNotification(t.gql)).data.sendTestNotification).toMatchObject({
      sent: true,
      reason: null,
    });
    expect(stub.to(ALERTS)).toEqual([
      {
        token: ALERTS,
        environment: 'development',
        pushType: 'alert',
        topic: 'me.deplane.app',
        priority: 10,
        // The backend names its server; the relay adds nothing.
        payload: expect.objectContaining({
          aps: expect.any(Object) as unknown,
          server: await serverId(t),
        }) as unknown,
        apnsId: expect.stringMatching(/^[0-9a-f-]{36}$/u) as unknown,
      },
    ]);
    stub.refuse(410, 'Unregistered', true);
    const gone = await testNotification(t.gql);
    expect(gone.errors).toBeUndefined();
    expect(gone.data.sendTestNotification).toMatchObject({ sent: false, reason: 'Unregistered' });
    expect((await pushStatus(t.gql)).data.pushStatus.device).toMatchObject({
      hasApnsToken: false,
    });
  });

  it('tests every phone it notifies through the relay at once, saying how each went', async () => {
    const count = async () =>
      (
        await t.gql<{ pushSettings: { notifiableDevices: number } }>(
          '{ pushSettings { notifiableDevices } }',
        )
      ).data.pushSettings.notifiableDevices;
    expect(await count()).toBe(0);
    expect(await t.gql('mutation { sendTestNotifications { deviceId name sent reason } }')).toEqual(
      { data: { sendTestNotifications: [] } },
    );

    const IPAD_TOKEN = hex('d1');
    await register(t.gql, { deviceId: IPAD, name: 'Dale’s iPad', apnsToken: IPAD_TOKEN });
    await register(t.gql);
    // Not tested: notifications off, and a phone that silenced this server.
    await register(t.gql, {
      deviceId: OFF,
      name: 'Off',
      apnsToken: hex('e1'),
      notifications: false,
    });
    await register(t.gql, { deviceId: QUIET, name: 'Quiet', apnsToken: hex('f1'), notify: false });
    expect(await count()).toBe(2);

    // The first to go (the iPad, registered first) is refused.
    stub.refuse(400, 'BadDeviceToken');
    const { data } = await t.gql<{ sendTestNotifications: unknown }>(
      'mutation { sendTestNotifications { deviceId name sent reason } }',
    );
    expect(data.sendTestNotifications).toEqual([
      { deviceId: IPAD, name: 'Dale’s iPad', sent: false, reason: 'BadDeviceToken' },
      { deviceId: PHONE, name: 'Dale’s iPhone', sent: true, reason: null },
    ]);
    // The same alert sendTestNotification sends, the way every push goes.
    const [alert] = stub.alerts(ALERTS);
    expect(alert).toMatchObject({
      pushType: 'alert',
      topic: 'me.deplane.app',
      priority: 10,
      payload: { server: await serverId(t) },
    });
    expect(stub.alerts(IPAD_TOKEN)).toHaveLength(1);
    expect(stub.to(hex('e1'))).toEqual([]);
    expect(stub.to(hex('f1'))).toEqual([]);
  });

  it('sends the outbox’s alerts through it, retrying what it says to and what never got there', async () => {
    await register(t.gql);
    // UA 2012 from Newark, saved 4 hours out; late and given a gate 3 hours before.
    t.clock.set('2026-11-27T18:00:00Z');
    await addFlight(t, 'UAL2012-KEWR-2026-11-27');
    t.clock.set('2026-11-27T19:30:00Z');
    await t.poll();
    stub.refuse(429, 'RateLimited', false, true);
    await send(t);
    expect(await outbox(t, "kind = 'alert'")).toEqual([
      { kind: 'alert', status: 'pending', attempts: 1, token: ALERTS },
    ]);
    // A proxy's error page, not the relay's answer: a 503 is worth another try.
    stub.raw(503, '<html>Service Unavailable</html>');
    t.clock.advance(31_000);
    await send(t);
    expect(await outbox(t, "kind = 'alert'")).toEqual([
      { kind: 'alert', status: 'pending', attempts: 2, token: ALERTS },
    ]);
    t.clock.advance(61_000);
    await send(t);
    expect(await outbox(t, "kind = 'alert'")).toEqual([
      { kind: 'alert', status: 'sent', attempts: 3, token: ALERTS },
    ]);
    // The same push each time, each try with its own apns-id (as straight to APNs).
    const [first, , third] = stub.alerts(ALERTS);
    expect({ ...third, apnsId: undefined }).toEqual({ ...first, apnsId: undefined });
    expect(first).toMatchObject({
      topic: 'me.deplane.app',
      pushType: 'alert',
      priority: 10,
      collapseId: 'UAL2012-KEWR-2026-11-27',
    });
  });

  it('sends a saved flight’s silent refresh through it, with its server beside aps', async () => {
    await register(t.gql);
    t.clock.set('2026-11-27T18:00:00Z');
    await addFlight(t, 'UAL2012-KEWR-2026-11-27');
    t.clock.set('2026-11-27T19:30:00Z');
    await t.poll();
    await send(t);
    expect(stub.refreshes(ALERTS)).toEqual([
      expect.objectContaining({
        pushType: 'background',
        topic: 'me.deplane.app',
        priority: 5,
        payload: expect.objectContaining({
          aps: { 'content-available': 1 },
          server: await serverId(t),
          kind: 'refresh',
        }) as unknown,
      }),
    ]);
    expect(stub.alerts(ALERTS)[0]?.payload.server).toBe(await serverId(t));
  });

  it('fails for good what the relay refuses for good', async () => {
    await register(t.gql);
    t.clock.set('2026-11-27T18:00:00Z');
    await addFlight(t, 'UAL2012-KEWR-2026-11-27');
    t.clock.set('2026-11-27T19:30:00Z');
    await t.poll();
    stub.refuse(403, 'TopicNotServed');
    await send(t);
    expect(await outbox(t, "kind = 'alert'")).toEqual([
      { kind: 'alert', status: 'failed', attempts: 1, token: ALERTS },
    ]);
  });

  it('tries again later when the relay can’t be reached, and says so in pushSettings', async () => {
    await register(t.gql);
    await stub.stop();
    const unreachable = await testNotification(t.gql);
    expect(unreachable.errors).toBeUndefined();
    expect(unreachable.data.sendTestNotification).toMatchObject({ sent: false });
    expect(unreachable.data.sendTestNotification.reason).toMatch(
      /^Couldn't reach the push relay: .+$/u,
    );
    const { data } = await t.gql<{ pushSettings: { relay: unknown } }>(SETTINGS);
    expect(data.pushSettings.relay).toEqual({
      reachable: false,
      servesTopic: false,
      topics: [],
      version: null,
      error: expect.any(String) as unknown,
    });
    await stub.start();
  });
});
