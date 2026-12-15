import { sql } from 'drizzle-orm';
import request from 'supertest';
import { z } from 'zod';

import { Database } from '../src/core/database/index.js';
import { PairingBootstrap } from '../src/pairing/bootstrap.service.js';
import { runPair } from '../src/pairing/cli.js';
import { startApp, type TestApp } from './support/app.js';

// Pairing (PAIRING-CONTRACT.md) over plain HTTP, as the page and the app use
// it: a code from createPairing (or the CLI, or the first start), redeemed
// with no key at POST /api/pair for the phone's own key, then that key's
// devices. Over Iroh: test/iroh.e2e-spec.ts.
vi.hoisted(() => {
  process.env.RATE_LIMIT_PER_MINUTE = '1000';
  process.env.PUBLIC_URL = 'https://deplane.example.com/';
});

const CREATE = `mutation ($name: String) {
  createPairing(name: $name) { id code link expiresAt }
}`;
const STATUS = 'query ($id: ID!) { pairing(id: $id) { id expiresAt redeemedAt deviceName } }';
const DEVICES = '{ pairedDevices { keyId name createdAt lastUsedAt current paired } }';
const REVOKE = 'mutation ($keyId: ID!) { revokePairedDevice(keyId: $keyId) }';

interface Pairing {
  id: string;
  code: string;
  link: string;
  expiresAt: string;
}
interface Device {
  keyId: string;
  name: string;
  current: boolean;
}

const quiet = { out: () => {}, err: () => {} };

const Paired = z.object({
  apiKey: z.string(),
  keyId: z.string(),
  ticket: z.string().nullable(),
  url: z.string().nullable(),
});
const pairedOf = (response: { body: unknown }) => Paired.parse(response.body);
const Devices = z.object({
  data: z.object({
    pairedDevices: z.array(z.object({ name: z.string(), current: z.boolean() }).loose()),
  }),
});

describe('pairing (e2e)', () => {
  let t: TestApp;

  beforeEach(async () => {
    t = await startApp();
  });

  afterEach(async () => {
    await t.close();
  });

  const create = async (name?: string) => {
    const { data, errors } = await t.gql<{ createPairing: Pairing }>(CREATE, { name });
    expect(errors).toBeUndefined();
    return data.createPairing;
  };
  const redeem = (body: object) => request(t.app.getHttpServer()).post('/api/pair').send(body);
  const as = (key: string) => (query: string, variables?: Record<string, unknown>) =>
    request(t.app.getHttpServer())
      .post('/graphql')
      .set('Authorization', `Bearer ${key}`)
      .send({ query, variables });
  const trail = async () =>
    (
      await t.app
        .get(Database)
        .db.execute<{ kind: string; summary: string; detail: unknown }>(
          sql`select kind, summary, detail from audit_events where kind like 'pairing.%' order by id`,
        )
    ).rows;

  it('makes a code and link, redeemed once for a phone’s own key, which then works', async () => {
    const pairing = await create('Dale’s iPhone');
    expect(pairing.code).toMatch(/^[0-9A-HJKMNP-TV-Z]{4}(-[0-9A-HJKMNP-TV-Z]{4}){2}$/u);
    // No ticket (IROH off), PUBLIC_URL's address: the link carries what it has.
    expect(pairing.link).toBe(
      `deplane://pair?code=${pairing.code}&url=https%3A%2F%2Fdeplane.example.com`,
    );
    expect(pairing.expiresAt).toBe('2026-11-27T20:10:00Z');
    const before = await t.gql<{ pairing: { redeemedAt: string | null } }>(STATUS, {
      id: pairing.id,
    });
    expect(before.data.pairing).toEqual({
      id: pairing.id,
      expiresAt: pairing.expiresAt,
      redeemedAt: null,
      deviceName: null,
    });

    const response = await redeem({ code: pairing.code, deviceName: 'Dale’s iPhone' }).expect(200);
    expect(response.headers['cache-control']).toBe('no-store');
    const paired = pairedOf(response);
    expect(paired).toMatchObject({ ticket: null, url: 'https://deplane.example.com' });
    expect(paired.apiKey).toMatch(/^sk_/u);
    // What it paired with (SERVERS-CONTRACT.md): serverInfo, enums as strings, and the API version.
    const info = await t.gql<{ serverInfo: unknown }>(
      '{ serverInfo { id name platform version release dataSources routes { kind address label } } }',
    );
    expect(response.body).toMatchObject({ server: info.data.serverInfo });
    expect(response.body).toMatchObject({
      server: {
        name: 'Deplane',
        platform: 'other',
        version: 'unknown',
        dataSources: ['PREVIEW', 'MOCK'],
        routes: [{ kind: 'URL', address: 'https://deplane.example.com', label: 'Local network' }],
      },
    });
    // The API versions too, which GraphQL leaves to /api/info.
    expect(response.body).toHaveProperty('server.apiVersion');
    expect(response.body).toHaveProperty('server.oldestApiVersion');
    const after = await t.gql<{ pairing: unknown }>(STATUS, { id: pairing.id });
    expect(after.data.pairing).toMatchObject({
      redeemedAt: '2026-11-27T20:00:00Z',
      deviceName: 'Dale’s iPhone',
    });

    const phone = as(paired.apiKey);
    const devices = await phone(DEVICES).expect(200);
    expect(Devices.parse(devices.body).data.pairedDevices).toEqual([
      expect.objectContaining({ name: 'phone: Dale’s iPhone', current: true, paired: true }),
      expect.objectContaining({ name: 'app', current: false, paired: false }),
    ]);
    // paired: the redeem's key, not the hand-made one. Last seen: this very request.
    expect(JSON.stringify(devices.body)).toMatch(
      /"name":"phone: Dale’s iPhone","createdAt":"[^"]+","lastUsedAt":"20\d\d-/u,
    );
    await redeem({ code: pairing.code }).expect(400, { error: 'INVALID_CODE' });

    // In the trail, without the code or a key.
    const events = await trail();
    expect(events.map((event) => event.kind)).toEqual([
      'pairing.created',
      'pairing.redeemed',
      'pairing.refused',
    ]);
    expect(events[2]?.detail).toEqual({ reason: 'used' });
    const written = JSON.stringify(events);
    expect(written).not.toContain(pairing.code);
    expect(written).not.toContain(pairing.code.replaceAll('-', ''));
    expect(written).not.toContain(paired.apiKey);
  });

  it('lets exactly one of two redeems of the same code at once win', async () => {
    const { code } = await create();
    const answers = await Promise.all([
      redeem({ code, deviceName: 'first' }),
      redeem({ code, deviceName: 'second' }),
      redeem({ code: code.toLowerCase().replaceAll('-', ' '), deviceName: 'third' }),
    ]);
    expect(answers.map((answer) => answer.status).toSorted((a, b) => a - b)).toEqual([
      200, 400, 400,
    ]);
    const devices = await t.gql<{ pairedDevices: Device[] }>(DEVICES);
    expect(devices.data.pairedDevices.filter((each) => each.name.startsWith('phone'))).toHaveLength(
      1,
    );
  });

  it('answers a wrong, an expired and a used code alike', async () => {
    const used = await create();
    await redeem({ code: used.code }).expect(200);
    const expiring = await create();
    t.clock.advance(10 * 60_000);
    const wrong = await redeem({ code: 'ZZZZ-ZZZZ-ZZZZ' }).expect(400);
    const expired = await redeem({ code: expiring.code }).expect(400);
    const again = await redeem({ code: used.code }).expect(400);
    const malformed = await redeem({ code: 'hello' }).expect(400);
    for (const answer of [wrong, expired, again, malformed]) {
      expect(answer.body).toEqual({ error: 'INVALID_CODE' });
    }
    const reasons = (await trail())
      .filter((event) => event.kind === 'pairing.refused')
      .map((event) => event.detail);
    expect(reasons).toEqual([
      { reason: 'unknown' },
      { reason: 'expired' },
      { reason: 'used' },
      { reason: 'malformed' },
    ]);
  });

  it('refuses every redeem for a minute after 10 failures, the right code too', async () => {
    const { code } = await create();
    for (let tries = 0; tries < 10; tries += 1) {
      await redeem({ code: 'ZZZZ-ZZZZ-ZZZZ' }).expect(400);
    }
    await redeem({ code }).expect(429, { error: 'RATE_LIMITED' });
    await redeem({ code: 'ZZZZ-ZZZZ-ZZZZ' }).expect(429);
    t.clock.advance(60_000);
    await redeem({ code, deviceName: 'patient' }).expect(200);
  });

  it('lets a key have 5 codes waiting, not 6', async () => {
    for (let made = 0; made < 5; made += 1) {
      await create();
    }
    const sixth = await t.gql(CREATE);
    expect(sixth.errors?.[0]?.extensions.code).toBe('RATE_LIMITED');
    // Once they expire, there's room again.
    t.clock.advance(10 * 60_000);
    await create();
  });

  it('revokes another device’s key, but not the one asking', async () => {
    const { code } = await create();
    const paired = pairedOf(await redeem({ code, deviceName: 'old phone' }).expect(200));
    const { keyId } = paired;
    const { data } = await t.gql<{ pairedDevices: Device[] }>(DEVICES);
    const mine = data.pairedDevices.find((each) => each.current);
    expect(mine?.name).toBe('app');

    const refused = await t.gql(REVOKE, { keyId: mine?.keyId });
    expect(refused.errors?.[0]?.extensions.code).toBe('BAD_INPUT');
    expect(await t.gql(REVOKE, { keyId })).toEqual({ data: { revokePairedDevice: true } });
    expect(await t.gql(REVOKE, { keyId })).toEqual({ data: { revokePairedDevice: false } });
    expect(await t.gql(REVOKE, { keyId: 'not-a-key' })).toEqual({
      data: { revokePairedDevice: false },
    });
    await as(paired.apiKey)(DEVICES).expect(401);
    const after = await t.gql<{ pairedDevices: Device[] }>(DEVICES);
    expect(after.data.pairedDevices.map((each) => each.name)).toEqual(['app']);
    expect((await trail()).at(-1)?.kind).toBe('pairing.revoked');
  });

  it('says nothing of a code that isn’t one', async () => {
    const unknown = await t.gql(STATUS, { id: '00000000-0000-4000-8000-000000000000' });
    expect(unknown).toEqual({ data: { pairing: null } });
    expect(await t.gql(STATUS, { id: 'nope' })).toEqual({ data: { pairing: null } });
  });

  it('prints a first-start code only while no key works and no phone has paired', async () => {
    const bootstrap = t.app.get(PairingBootstrap);
    const printed: string[] = [];
    const print = (text: string) => {
      printed.push(text);
    };
    // startApp's key works: nothing.
    await expect(bootstrap.run(print)).resolves.toBeNull();
    await t.app.get(Database).db.execute(sql`truncate api_keys`);

    const first = await bootstrap.run(print);
    expect(first?.expiresAt).toEqual(new Date('2026-11-27T21:00:00Z'));
    expect(printed).toHaveLength(1);
    expect(printed[0]).toContain(first?.code);
    // A restart ends the last start's code before making its own.
    const second = await bootstrap.run(print);
    expect(printed).toHaveLength(2);
    await redeem({ code: first?.code }).expect(400);
    await redeem({ code: second?.code, deviceName: 'first phone' }).expect(200);
    // Paired once: never again, even with every key revoked.
    await t.app.get(Database).db.execute(sql`update api_keys set revoked_at = now()`);
    await expect(bootstrap.run(print)).resolves.toBeNull();
    expect(printed).toHaveLength(2);
  });

  it('makes a code from the CLI with no key behind it, and serves its page until it’s used', async () => {
    const out: string[] = [];
    const ended = runPair(
      ['--name', 'kitchen iPad', '--serve', '--port', '0'],
      {
        out: (line) => {
          out.push(line);
        },
        err: () => {},
      },
      {
        pollMs: 20,
        graceMs: 50,
        onServing: (url) => {
          void (async () => {
            const page = await fetch(url);
            expect(page.status).toBe(200);
            const code = new URL(out.join('')).searchParams.get('code');
            expect(await page.text()).toContain(code);
            await redeem({ code, deviceName: 'iPad' }).expect(200);
          })();
        },
      },
    );
    await expect(ended).resolves.toBe('redeemed');
    const link = new URL(out.join(''));
    expect(link.searchParams.get('url')).toBe('https://deplane.example.com');
    expect(link.searchParams.has('key')).toBe(false);
    // And without --serve, it only prints.
    await expect(runPair([], quiet)).resolves.toBeUndefined();
  });
});
