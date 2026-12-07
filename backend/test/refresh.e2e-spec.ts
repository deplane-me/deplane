import { sql } from 'drizzle-orm';

import { Database } from '../src/core/database/index.js';
import { SILENCED } from '../src/push/outbox.js';
import { minutes } from '../src/time.js';
import { startApp, type TestApp } from './support/app.js';
import {
  ACTIVITY,
  ALERTS,
  IPAD,
  outbox,
  register,
  reportActivity,
  send,
  serverId,
  STARTS,
} from './support/push.js';
import { addFlight } from './support/queries.js';

// The offline copy's half on the server: myFlights says when and by whom it
// was built (generatedAt, serverId), every push names its server beside
// `aps`, and a saved flight's change sends each notified device a silent
// refresh, at most one waiting and one every 10 minutes per device. To the
// APNs stub (support/apns-stub.ts).
const stub = await vi.hoisted(async () => {
  process.env.RATE_LIMIT_PER_MINUTE = '1000';
  const { startApnsStub } = await import('./support/apns-stub.js');
  return startApnsStub();
});

afterAll(async () => {
  await stub.stop();
});

const UA2012 = 'UAL2012-KEWR-2026-11-27';
const AA100 = 'AAL100-KJFK-2026-11-27';

describe('the offline copy (e2e, fake provider, APNs stub)', () => {
  let t: TestApp;

  beforeEach(async () => {
    t = await startApp();
    stub.reset();
  });

  afterEach(async () => {
    await t.close();
  });

  const skipped = async () =>
    (
      await t.app
        .get(Database)
        .db.execute<{ device_id: string | null; detail: { push: string; reason: string } }>(
          sql`select device_id, detail from audit_events where kind = 'push.skipped' order by id`,
        )
    ).rows
      .filter((row) => row.detail.push === 'refresh')
      .map((row) => row.detail.reason);

  const pollAt = async (at: string) => {
    t.clock.set(at);
    expect(await t.poll()).toBe(1);
  };

  /** UA 2012, saved 4 hours out: late and given a gate at 19:30, its gate moved at 21:10. */
  async function ua2012() {
    t.clock.set('2026-11-27T18:00:00Z');
    await addFlight(t, UA2012);
    await pollAt('2026-11-27T19:30:00Z');
    await pollAt('2026-11-27T21:10:00Z');
  }

  // push-relay.e2e-spec.ts has PUSH=relay, push-off.e2e-spec.ts PUSH=off.
  it('says it pushes with its own APNs key (PUSH=apns)', async () => {
    const { data } = await t.gql<{ pushSettings: unknown }>(
      '{ pushSettings { mode topic relayUrl ours relay { reachable } } }',
    );
    expect(data.pushSettings).toEqual({
      mode: 'APNS',
      topic: 'me.deplane.app',
      relayUrl: null,
      ours: false,
      relay: null,
    });
  });

  it('says when myFlights was built and by which server', async () => {
    t.clock.set('2026-11-27T18:00:00Z');
    await addFlight(t, UA2012);
    const { data } = await t.gql<{
      myFlights: {
        generatedAt: string;
        serverId: string;
        flights: { id: string }[];
        conditions: unknown[];
      };
    }>('{ myFlights { generatedAt serverId flights { id } conditions { observedAt } } }');
    expect(data.myFlights).toEqual({
      generatedAt: '2026-11-27T18:00:00Z',
      serverId: await serverId(t),
      flights: [{ id: UA2012 }],
      // The fake fetches no delays (aeroapi-tracking.e2e-spec.ts has them stored).
      conditions: [],
    });
    // The same server in every data source.
    const preview = await t.preview<{ myFlights: { serverId: string } }>(
      '{ myFlights { serverId } }',
    );
    expect(preview.data.myFlights.serverId).toBe(data.myFlights.serverId);
  });

  it('sends a silent refresh when a saved flight changes, its server beside aps', async () => {
    await register(t.gql);
    t.clock.set('2026-11-27T18:00:00Z');
    await addFlight(t, UA2012);
    await pollAt('2026-11-27T19:30:00Z');
    expect(await send(t)).toBe(2);
    const [refresh] = stub.refreshes(ALERTS);
    expect(refresh?.headers).toMatchObject({
      'apns-push-type': 'background',
      'apns-topic': 'me.deplane.app',
      'apns-priority': '5',
    });
    expect(refresh?.headers['apns-collapse-id']).toBeUndefined();
    expect(refresh?.body).toEqual({
      aps: { 'content-available': 1 },
      server: await serverId(t),
      kind: 'refresh',
      flight: UA2012,
    });
    // Nothing changes on the next poll: no refresh.
    t.clock.advance(minutes(15));
    await t.poll();
    expect(await send(t)).toBe(0);
  });

  it('keeps one refresh waiting per device: a second change while it’s unsent adds none', async () => {
    await register(t.gql);
    await ua2012();
    expect(await outbox(t, "kind = 'refresh'")).toEqual([
      { kind: 'refresh', status: 'pending', attempts: 0, token: ALERTS },
    ]);
    expect(await skipped()).toEqual([
      expect.stringMatching(/^a refresh is already waiting for this device \(outbox row \d+\)$/u),
    ]);
    await send(t);
    expect(stub.refreshes(ALERTS)).toHaveLength(1);
  });

  it('holds a refresh until 10 minutes after the last one went', async () => {
    await register(t.gql);
    t.clock.set('2026-11-27T18:00:00Z');
    await addFlight(t, UA2012);
    await pollAt('2026-11-27T19:30:00Z');
    await send(t);
    // As if the last refresh had gone 4 minutes before the gate moves.
    await t.app
      .get(Database)
      .db.execute(
        sql`update push_outbox set sent_at = '2026-11-27T21:06:00Z' where kind = 'refresh'`,
      );
    await pollAt('2026-11-27T21:10:00Z');
    expect(stub.refreshes(ALERTS)).toHaveLength(1);
    // The gate change's alert goes; its refresh waits until 21:16.
    await send(t);
    expect(stub.alerts(ALERTS)).toHaveLength(2);
    expect(stub.refreshes(ALERTS)).toHaveLength(1);
    t.clock.set('2026-11-27T21:15:59Z');
    expect(await send(t)).toBe(0);
    t.clock.set('2026-11-27T21:16:00Z');
    expect(await send(t)).toBe(1);
    expect(stub.refreshes(ALERTS)).toHaveLength(2);
  });

  it('sends none to a device that’s silenced or has no token, nor to another data source’s', async () => {
    await register(t.gql, { notify: false });
    await register(t.gql, { deviceId: IPAD, apnsToken: null });
    t.clock.set('2026-11-27T17:00:00Z');
    await addFlight(t, AA100);
    t.clock.set('2026-11-27T18:30:00Z');
    await t.poll();
    expect(await outbox(t, "kind = 'refresh'")).toEqual([]);
    expect((await skipped()).toSorted()).toEqual(
      [SILENCED, 'this device has no notification token'].toSorted(),
    );
    // A preview flight's change reaches no live device.
    await register(t.gql);
    await addFlight({ ...t, gql: t.preview }, UA2012);
    t.clock.set('2026-11-27T19:30:00Z');
    await t.poll();
    expect(await outbox(t, "kind = 'refresh'")).toEqual([]);
  });

  it('puts the server beside aps on Live Activity pushes, not in their content state', async () => {
    await register(t.gql, { startToken: STARTS, liveActivities: true });
    t.clock.set('2026-11-27T17:00:00Z');
    await addFlight(t, AA100);
    await reportActivity(t.gql, AA100);
    await send(t);
    t.clock.set('2026-11-27T18:30:00Z');
    await t.poll();
    await send(t);
    expect(stub.events(ACTIVITY)).toEqual(['update', 'end']);
    const server = await serverId(t);
    expect(stub.pushes.length).toBeGreaterThanOrEqual(4);
    for (const push of stub.pushes) {
      expect(push.body.server).toBe(server);
    }
    for (const push of stub.to(ACTIVITY)) {
      expect(push.body.aps['content-state']).toBeTypeOf('object');
      expect(push.body.aps['content-state']).not.toHaveProperty('server');
    }
  });
});
