import { sql } from 'drizzle-orm';

import { Database } from '../src/core/database/index.js';
import { LiveActivityStarter } from '../src/push/starter.service.js';
import { minutes } from '../src/time.js';
import { startApp, type TestApp } from './support/app.js';
import { addFlight } from './support/queries.js';

// With PUSH=off (vitest.config.ts sets it for every e2e file): the push
// mutations still work, nothing is written to the outbox and nothing is sent.
vi.hoisted(() => {
  process.env.RATE_LIMIT_PER_MINUTE = '1000';
});

const PHONE = '7b0c3f5e-1d2a-4e8b-9c6d-2f4a8b1e3c5d';
const TOKEN = 'a1'.repeat(32);

describe('pushes with no APNs key (e2e)', () => {
  let t: TestApp;

  beforeEach(async () => {
    t = await startApp();
  });

  afterEach(async () => {
    await t.close();
  });

  it('registers devices and activities, and sends nothing', async () => {
    const registered = await t.gql<{ registerDevice: { hasApnsToken: boolean } }>(
      `mutation($input: RegisterDeviceInput!) { registerDevice(input: $input) { hasApnsToken } }`,
      {
        input: {
          deviceId: PHONE,
          name: null,
          environment: 'PRODUCTION',
          apnsToken: TOKEN,
          startToken: TOKEN,
          notifications: true,
          liveActivities: true,
        },
      },
    );
    expect(registered.data.registerDevice.hasApnsToken).toBe(true);
    const status = await t.gql<{ pushStatus: unknown }>(
      `query($d: ID!) { pushStatus(deviceId: $d) { device { environment } } }`,
      { d: PHONE },
    );
    expect(status.data.pushStatus).toEqual({ device: { environment: 'PRODUCTION' } });
    const settings = await t.gql<{ pushSettings: unknown }>(
      '{ pushSettings { mode relayUrl ours relay { reachable } } }',
    );
    expect(settings.data.pushSettings).toEqual({
      mode: 'OFF',
      relayUrl: null,
      ours: false,
      relay: null,
    });
    // Inside the start window, polled to the gate.
    await addFlight(t, 'UAL2113-KSFO-2026-11-27');
    const reported = await t.gql<{ registerLiveActivity: boolean }>(
      `mutation($d: ID!) { registerLiveActivity(deviceId: $d, flightId: "UAL2113-KSFO-2026-11-27", token: "${TOKEN}") }`,
      { d: PHONE },
    );
    expect(reported.data.registerLiveActivity).toBe(true);
    for (let step = 0; step < 30; step += 1) {
      t.clock.advance(minutes(5));
      await t.poll();
    }
    expect(await t.app.get(LiveActivityStarter).startDue()).toBe(0);
    expect(await t.send()).toBe(0);
    const outbox = await t.app
      .get(Database)
      .db.execute<{ n: number }>(sql`select count(*)::int as n from push_outbox`);
    expect(outbox.rows).toEqual([{ n: 0 }]);
  });

  it('asks the app for no tokens', async () => {
    expect(await t.gql('{ pushRegistration { tokens relayUrl serverKey } }')).toEqual({
      data: { pushRegistration: { tokens: 'NONE', relayUrl: null, serverKey: null } },
    });
  });

  it('refuses a test notification, saying why', async () => {
    const { data, errors } = await t.gql<{ testNotification: unknown } | null>(
      `mutation($d: ID!) { testNotification(deviceId: $d) { deviceId sent reason } }`,
      { d: PHONE },
    );
    expect(data).toBeNull();
    expect(errors?.[0]).toMatchObject({
      message: 'Push notifications aren’t set up on the server (it has no APNs key or push relay).',
      extensions: { code: 'PROVIDER_UNAVAILABLE' },
    });
  });

  // docs/api-versioning.md: iOS 1.0's shape, a Boolean with the reason beside it.
  it('tells iOS 1.0 the same, beside false', async () => {
    const { data, errors } = await t.gql<{ sendTestNotification: boolean }>(
      'mutation($d: ID!) { sendTestNotification(deviceId: $d) }',
      { d: PHONE },
    );
    expect(data).toEqual({ sendTestNotification: false });
    expect(errors?.[0]).toMatchObject({
      message: 'Push notifications aren’t set up on the server (it has no APNs key or push relay).',
      extensions: { code: 'PROVIDER_UNAVAILABLE' },
    });
  });

  it('refuses to test every phone, saying why', async () => {
    const { data, errors } = await t.gql<{ sendTestNotifications: unknown } | null>(
      'mutation { sendTestNotifications { deviceId sent } }',
    );
    expect(data).toBeNull();
    expect(errors?.[0]).toMatchObject({
      message: 'Push notifications aren’t set up on the server (it has no APNs key or push relay).',
      extensions: { code: 'PROVIDER_UNAVAILABLE' },
    });
  });
});
