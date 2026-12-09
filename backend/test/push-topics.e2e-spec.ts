import { sql } from 'drizzle-orm';

import { Database } from '../src/core/database/index.js';
import { startApp, type TestApp } from './support/app.js';
import { ALERTS, hex, IPAD, PHONE, pushStatus, register, send, STARTS } from './support/push.js';
import { addFlight } from './support/queries.js';

// More than one app of the team (APNS_TOPICS, docs/PUSH-CONTRACT.md): each
// phone registers the bundle id its tokens are for, and every push to it
// goes there; a phone that names none gets APNS_TOPIC's. The APNs stub,
// never Apple.
const stub = await vi.hoisted(async () => {
  process.env.RATE_LIMIT_PER_MINUTE = '1000';
  process.env.APNS_TOPICS = ' me.deplane.app.dev , me.deplane.app';
  const { startApnsStub } = await import('./support/apns-stub.js');
  return startApnsStub();
});

afterAll(async () => {
  await stub.stop();
});

const DEV = 'me.deplane.app.dev';
const IPAD_ALERTS = hex('a2');
const IPAD_STARTS = hex('b2');

const testNotification = (gql: TestApp['gql']) =>
  gql<{ sendTestNotification: boolean }>(
    'mutation($d: ID!) { sendTestNotification(deviceId: $d) }',
    { d: PHONE },
  );

describe('pushing to more than one app (e2e, APNS_TOPICS, APNs stub)', () => {
  let t: TestApp;

  beforeEach(async () => {
    t = await startApp();
    stub.reset();
  });

  afterEach(async () => {
    await t.close();
  });

  /** Each device's stored topic, by id. */
  async function storedTopics(): Promise<Record<string, string | null>> {
    const { rows } = await t.app
      .get(Database)
      .db.execute<{ id: string; topic: string | null }>(sql`select id, topic from devices`);
    return Object.fromEntries(rows.map((row) => [row.id, row.topic]));
  }

  /** PHONE as Deplane Dev, IPAD as the App Store app (no topic), both taking everything. */
  async function registerBoth() {
    await register(t.gql, { topic: DEV, startToken: STARTS, liveActivities: true });
    await register(t.gql, {
      deviceId: IPAD,
      apnsToken: IPAD_ALERTS,
      startToken: IPAD_STARTS,
      liveActivities: true,
    });
  }

  it('says every app it pushes to, APNS_TOPIC first', async () => {
    expect(await t.gql('{ pushRegistration { topic topics } pushSettings { topics } }')).toEqual({
      data: {
        pushRegistration: { topic: 'me.deplane.app', topics: ['me.deplane.app', DEV] },
        pushSettings: { topics: ['me.deplane.app', DEV] },
      },
    });
  });

  it('sends each device’s alerts and refreshes to the app it registered', async () => {
    await registerBoth();
    t.clock.set('2026-11-27T17:00:00Z');
    await addFlight(t, 'AAL100-KJFK-2026-11-27');
    t.clock.set('2026-11-27T18:30:00Z');
    await t.poll();
    await send(t);
    expect(stub.alerts(ALERTS).map((push) => push.headers['apns-topic'])).toEqual([DEV]);
    expect(stub.refreshes(ALERTS).map((push) => push.headers['apns-topic'])).toEqual([DEV]);
    expect(stub.alerts(IPAD_ALERTS).map((push) => push.headers['apns-topic'])).toEqual([
      'me.deplane.app',
    ]);
    expect(await testNotification(t.gql)).toEqual({ data: { sendTestNotification: true } });
    expect(stub.alerts(ALERTS).at(-1)?.headers['apns-topic']).toBe(DEV);
  });

  it('starts each device’s Live Activities on the app it registered', async () => {
    await registerBoth();
    await addFlight(t, 'UAL2113-KSFO-2026-11-27');
    await send(t);
    expect(stub.to(STARTS).map((push) => push.headers['apns-topic'])).toEqual([
      `${DEV}.push-type.liveactivity`,
    ]);
    expect(stub.to(IPAD_STARTS).map((push) => push.headers['apns-topic'])).toEqual([
      'me.deplane.app.push-type.liveactivity',
    ]);
  });

  it('keeps a device’s app when it registers again without one', async () => {
    await registerBoth();
    await register(t.gql, { name: 'Renamed' });
    expect(await storedTopics()).toEqual({ [PHONE]: DEV, [IPAD]: null });
  });

  it('refuses an app it doesn’t push to, writing nothing', async () => {
    const { errors } = await register(t.gql, { topic: 'com.example.other' });
    expect(errors?.[0]).toMatchObject({
      message:
        'This server doesn’t push to com.example.other: it pushes to me.deplane.app, me.deplane.app.dev.',
      extensions: { code: 'BAD_INPUT' },
    });
    expect((await pushStatus(t.gql)).data.pushStatus.device).toBeNull();
  });

  it('sends nothing to a device whose app APNS_TOPICS no longer lists', async () => {
    await register(t.gql, { topic: DEV });
    await t.app
      .get(Database)
      .db.execute(sql`update devices set topic = 'me.deplane.app.old' where id = ${PHONE}`);
    const { data, errors } = await testNotification(t.gql);
    expect(data.sendTestNotification).toBe(false);
    expect(errors?.[0]?.message).toContain(
      "me.deplane.app.old isn't one of this server's apps (APNS_TOPIC, APNS_TOPICS)",
    );
    expect(stub.pushes).toEqual([]);
    expect((await pushStatus(t.gql)).data.pushStatus.device).toMatchObject({ hasApnsToken: true });
  });
});
