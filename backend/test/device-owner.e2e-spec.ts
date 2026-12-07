import { sql } from 'drizzle-orm';
import request from 'supertest';

import { ApiKeysService } from '../src/core/api-keys/index.js';
import { Database } from '../src/core/database/index.js';
import { startApp, type GqlBody, type TestApp } from './support/app.js';
import { joined, member } from './support/members.js';
import { IPAD, PHONE, pushStatus, register, reportActivity } from './support/push.js';
import { addFlight } from './support/queries.js';

// A device is the API key's that registered it (src/push/input.ts,
// ownerAfter; docs/api.md, "Devices and their keys"): another user's key's
// writes are FORBIDDEN and its pushStatus shows no device; a device with no
// owner (registered before devices had one) is claimed by the first key to
// write it; a revoked key's device by the next. The same user's other key
// takes it over (the phone paired again), retiring the old key when it was
// that phone's earlier pairing. A request with no key (open access) is let
// through, and claims nothing.
const stub = await vi.hoisted(async () => {
  process.env.OPEN_ACCESS = 'on';
  process.env.RATE_LIMIT_PER_MINUTE = '1000';
  const { startApnsStub } = await import('./support/apns-stub.js');
  return startApnsStub();
});

afterAll(async () => {
  await stub.stop();
});

const SHUTTLE = 'UAL2113-KSFO-2026-11-27';
const OTHERS = {
  message: 'This device is registered by another key.',
  extensions: { code: 'FORBIDDEN' },
};

/** GraphQL as a key (or none, with open access) asks it. */
const as =
  (t: TestApp, key: string | null): TestApp['gql'] =>
  async (query, variables) => {
    let call = request(t.app.getHttpServer()).post('/graphql');
    if (key !== null) {
      call = call.set('Authorization', `Bearer ${key}`);
    }
    const response = await call.send({ query, variables });
    // What the server answered, as the test says it is.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    return response.body as GqlBody<never>;
  };

const setNotify = (gql: TestApp['gql'], notify: boolean) =>
  gql<{ setDeviceNotify: { notify: boolean } | null }>(
    'mutation($d: ID!, $n: Boolean!) { setDeviceNotify(deviceId: $d, notify: $n) { notify } }',
    { d: PHONE, n: notify },
  );
const removeDevice = (gql: TestApp['gql']) =>
  gql<{ removeDevice: boolean }>('mutation($d: ID!) { removeDevice(deviceId: $d) }', { d: PHONE });
const endActivity = (gql: TestApp['gql']) =>
  gql<{ endLiveActivity: boolean }>(
    'mutation($d: ID!, $f: ID!) { endLiveActivity(deviceId: $d, flightId: $f) }',
    { d: PHONE, f: SHUTTLE },
  );
const testNotification = (gql: TestApp['gql']) =>
  gql<{ sendTestNotification: boolean }>(
    'mutation($d: ID!) { sendTestNotification(deviceId: $d) }',
    { d: PHONE },
  );

describe('devices and their keys (e2e)', () => {
  let t: TestApp;
  let owner: string | null;
  let other: { gql: TestApp['gql']; id: string; key: string };

  const ownerOfPhone = async () => {
    const result = await t.app
      .get(Database)
      .db.execute<{ api_key_id: string | null }>(
        sql`select api_key_id from devices where id = ${PHONE}`,
      );
    return result.rows[0]?.api_key_id;
  };

  beforeEach(async () => {
    t = await startApp();
    stub.reset();
    const keys = t.app.get(ApiKeysService);
    owner = (await keys.authenticate(t.key))?.id ?? null;
    // Another person: a member's phone.
    const sam = await member(t, 'Sam');
    other = { gql: sam.gql, id: sam.keyId, key: sam.key };
  });

  afterEach(async () => {
    await t.close();
  });

  it('records the key that registers a device', async () => {
    expect((await register(t.gql)).errors).toBeUndefined();
    expect(await ownerOfPhone()).toBe(owner);
    expect((await pushStatus(t.gql)).data.pushStatus.device).toMatchObject({ id: PHONE });
  });

  it('refuses another key’s writes with FORBIDDEN, and shows it no device', async () => {
    await register(t.gql);
    await addFlight(t, SHUTTLE);
    expect((await register(other.gql, { name: 'Not yours' })).errors).toEqual([
      expect.objectContaining(OTHERS),
    ]);
    expect((await setNotify(other.gql, false)).errors).toEqual([expect.objectContaining(OTHERS)]);
    expect((await removeDevice(other.gql)).errors).toEqual([expect.objectContaining(OTHERS)]);
    expect((await reportActivity(other.gql, SHUTTLE)).errors).toEqual([
      expect.objectContaining(OTHERS),
    ]);
    expect((await endActivity(other.gql)).errors).toEqual([expect.objectContaining(OTHERS)]);
    const tested = await testNotification(other.gql);
    expect(tested.data.sendTestNotification).toBe(false);
    expect(tested.errors).toEqual([expect.objectContaining(OTHERS)]);
    expect(stub.pushes).toHaveLength(0);
    expect((await pushStatus(other.gql)).data.pushStatus).toEqual({
      configured: true,
      device: null,
    });
    // Still the first key's, as it was.
    expect(await ownerOfPhone()).toBe(owner);
    expect((await pushStatus(t.gql)).data.pushStatus.device).toMatchObject({ id: PHONE });
    expect((await setNotify(t.gql, false)).data.setDeviceNotify).toEqual({ notify: false });
    expect((await reportActivity(t.gql, SHUTTLE)).data.registerLiveActivity).toBe(true);
    expect((await removeDevice(t.gql)).data.removeDevice).toBe(true);
  });

  it('gives a device with no owner to the first key that writes it', async () => {
    await register(t.gql);
    await t.app.get(Database).db.execute(sql`update devices set api_key_id = null`);
    expect((await setNotify(other.gql, false)).data.setDeviceNotify).toEqual({ notify: false });
    expect(await ownerOfPhone()).toBe(other.id);
    expect((await register(t.gql)).errors).toEqual([expect.objectContaining(OTHERS)]);
  });

  it('claims it when it writes nothing else, and when a Live Activity is reported', async () => {
    await register(t.gql);
    await addFlight(t, SHUTTLE);
    const db = t.app.get(Database).db;
    await db.execute(sql`update devices set api_key_id = null`);
    // notify is already on: nothing changes but the owner.
    expect((await setNotify(other.gql, true)).data.setDeviceNotify).toEqual({ notify: true });
    expect(await ownerOfPhone()).toBe(other.id);
    await db.execute(sql`update devices set api_key_id = null`);
    expect((await reportActivity(t.gql, SHUTTLE)).data.registerLiveActivity).toBe(true);
    expect(await ownerOfPhone()).toBe(owner);
  });

  it('lets the next key have a device whose key was revoked', async () => {
    await register(other.gql);
    await t.app.get(ApiKeysService).revoke(other.id);
    expect((await register(t.gql)).errors).toBeUndefined();
    expect(await ownerOfPhone()).toBe(owner);
  });

  it('lets a request with no key (open access) through, claiming nothing', async () => {
    const open = as(t, null);
    expect((await register(open)).errors).toBeUndefined();
    expect(await ownerOfPhone()).toBeNull();
    await register(other.gql);
    expect(await ownerOfPhone()).toBe(other.id);
    expect((await setNotify(open, false)).data.setDeviceNotify).toEqual({ notify: false });
    expect((await pushStatus(open)).data.pushStatus.device).toMatchObject({ id: PHONE });
    expect(await ownerOfPhone()).toBe(other.id);
    expect((await removeDevice(open)).data.removeDevice).toBe(true);
  });

  /** A pairing code from the owner, redeemed as the phone does: the phone's new key. */
  const pairPhone = async () => {
    const made = await t.gql<{ createPairing: { code: string } }>(
      'mutation { createPairing(name: "Dale’s iPhone") { code } }',
    );
    expect(made.errors).toBeUndefined();
    return joined(t, made.data.createPairing.code, 'Dale’s iPhone');
  };
  const works = async (key: string) =>
    (await t.app.get(ApiKeysService).authenticate(key)) !== undefined;
  const trail = async (like: string) =>
    (
      await t.app.get(Database).db.execute<{
        kind: string;
        detail: Record<string, unknown>;
      }>(sql`select kind, detail from audit_events where kind like ${like} order by id`)
    ).rows;

  describe('a phone paired again', () => {
    // The bug: each pairing gives the phone a new key, the phone keeps its
    // device id, and the new key was refused the device while the old one
    // still worked, so notifications could never be turned on again.
    it('lets the new key register the device, and retires the old pairing’s key', async () => {
      const first = await pairPhone();
      expect((await register(first.gql)).errors).toBeUndefined();
      const second = await pairPhone();
      expect((await register(second.gql)).errors).toBeUndefined();
      expect(await ownerOfPhone()).toBe(second.keyId);
      expect(await works(first.apiKey)).toBe(false);
      expect(await works(second.apiKey)).toBe(true);
      // It can be tested, and the owner's other keys are left alone.
      const tested = await testNotification(second.gql);
      expect(tested.errors).toBeUndefined();
      expect(tested.data.sendTestNotification).toBe(true);
      expect(stub.pushes).toHaveLength(1);
      expect(await works(t.key)).toBe(true);
      // In the trail: the takeover, and the old key's revoke as the phones list hears of one.
      expect(await trail('device.taken_over')).toEqual([
        expect.objectContaining({
          detail: { fromKeyId: first.keyId, toKeyId: second.keyId, retiredKeyId: first.keyId },
        }),
      ]);
      expect((await trail('pairing.revoked')).map((each) => each.detail)).toEqual([
        expect.objectContaining({ keyId: first.keyId, byKeyId: second.keyId, deviceId: PHONE }),
      ]);
    });

    it('works however many times it pairs, leaving one key working', async () => {
      const keys = [];
      for (let i = 0; i < 4; i += 1) {
        const paired = await pairPhone();
        expect((await register(paired.gql)).errors).toBeUndefined();
        expect((await setNotify(paired.gql, true)).errors).toBeUndefined();
        keys.push(paired);
      }
      const last = keys.at(-1);
      expect(await ownerOfPhone()).toBe(last?.keyId);
      const working = await Promise.all(keys.map((each) => works(each.apiKey)));
      expect(working).toEqual([false, false, false, true]);
    });

    it('takes the device over from the user’s other kinds of key, and keeps them', async () => {
      // The owner's own key (named "app", not a phone's: the Mac app's, a script's).
      expect((await register(t.gql)).errors).toBeUndefined();
      const phone = await pairPhone();
      expect((await register(phone.gql)).errors).toBeUndefined();
      expect(await ownerOfPhone()).toBe(phone.keyId);
      expect(await works(t.key)).toBe(true);
      expect(await trail('device.taken_over')).toEqual([
        expect.objectContaining({
          detail: { fromKeyId: owner, toKeyId: phone.keyId, retiredKeyId: null },
        }),
      ]);
      expect(await trail('pairing.revoked')).toEqual([]);
    });

    it('keeps an old phone key that has another device', async () => {
      const first = await pairPhone();
      await register(first.gql);
      await register(first.gql, { deviceId: IPAD });
      const second = await pairPhone();
      expect((await register(second.gql)).errors).toBeUndefined();
      expect(await ownerOfPhone()).toBe(second.keyId);
      expect(await works(first.apiKey)).toBe(true);
    });

    it('never lets another user’s new key have it', async () => {
      const mine = await pairPhone();
      await register(mine.gql);
      expect((await register(other.gql)).errors).toEqual([expect.objectContaining(OTHERS)]);
      expect(await ownerOfPhone()).toBe(mine.keyId);
      expect(await works(mine.apiKey)).toBe(true);
      expect(await trail('device.taken_over')).toEqual([]);
    });
  });
});
