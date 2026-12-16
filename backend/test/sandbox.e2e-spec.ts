import { sql } from 'drizzle-orm';
import request from 'supertest';

import { Database } from '../src/core/database/index.js';
import { ChangeFeed } from '../src/events/change-feed.js';
import { LIMIT_MESSAGES } from '../src/preview/limits.js';
import { startApp, type GqlBody, type TestApp } from './support/app.js';

// A Preview Server's sandboxes (src/preview/sandbox.ts, docs/api.md "A
// Preview Server"): X-Deplane-Device with the app's device id, no key, and
// the request is answered in `preview:<id>`, whatever X-Flights-Mode says;
// limited per device, per address and in new sandboxes a day (the client's
// address from X-Test-Client here, as PREVIEW_CLIENT_IP_HEADER names it).
vi.hoisted(() => {
  process.env.RATE_LIMIT_PER_MINUTE = '1000';
  process.env.PREVIEW_ONLY = 'on';
  process.env.PREVIEW_PER_DEVICE_PER_MINUTE = '5';
  process.env.PREVIEW_PER_IP_PER_MINUTE = '8';
  process.env.PREVIEW_NEW_SANDBOXES_PER_IP_PER_DAY = '3';
  process.env.PREVIEW_CLIENT_IP_HEADER = 'X-Test-Client';
});

const DEVICE = '14379373bafb116ad14b757a3cd2bdc9';
const OTHER = '0123456789abcdef0123456789abcdef';
const MINE = '{ myFlights { flights { id } } }';
const SAVE = 'mutation { addFlight(id: "DAL671-KJFK-2026-11-27") { id saved } }';

/** Four devices' ids, for the new-sandbox cap. */
const FIRST = 'a'.repeat(32);
const FOURTH = 'd'.repeat(32);
const FOUR = [FIRST, 'b'.repeat(32), 'c'.repeat(32), FOURTH];

const register = (id: string) =>
  `mutation { registerDevice(input: { deviceId: "${id}", environment: DEVELOPMENT, notifications: true, liveActivities: true }) { id } }`;

/** `count` answers that got in. */
const oks = (count: number) => Array.from({ length: count }, () => 'ok');

interface Mine {
  myFlights: { flights: { id: string }[] };
}

/** A GraphQL request from a device's sandbox, with no key, from `client`'s address. */
async function asDevice<T>(
  t: TestApp,
  device: string,
  query: string,
  { client = '203.0.113.1', ...headers }: Record<string, string> = {},
) {
  const response = await request(t.app.getHttpServer())
    .post('/graphql')
    .set({ 'X-Deplane-Device': device, 'X-Test-Client': client, ...headers })
    .send({ query });
  // What the server answered, as the test says it is.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  return { status: response.status, body: response.body as GqlBody<T> };
}

const ids = (mine: Mine | null | undefined) =>
  (mine?.myFlights.flights ?? []).map((each) => each.id);

/** The codes of `count` requests' answers from a device, in order. */
async function codes(t: TestApp, device: string, client: string, count: number) {
  const answers: string[] = [];
  for (let index = 0; index < count; index += 1) {
    const { body } = await asDevice(t, device, '{ viewer { keyId } }', { client });
    answers.push(body.errors?.[0]?.extensions.code ?? 'ok');
  }
  return answers;
}

/** An event stream's reader: reads until its text so far matches (a few seconds at most), and answers it. */
function reading(response: Response): (pattern: RegExp) => Promise<string> {
  const reader = response.body?.getReader();
  const decoder = new TextDecoder();
  let text = '';
  return async (pattern) => {
    if (reader === undefined) {
      return text;
    }
    const deadline = Date.now() + 5000;
    while (!pattern.test(text) && Date.now() < deadline) {
      const { value } = await reader.read();
      text += decoder.decode(value, { stream: true });
    }
    return text;
  };
}

describe('a Preview Server’s sandboxes (e2e)', () => {
  let t: TestApp;

  beforeEach(async () => {
    t = await startApp();
  });

  afterEach(async () => {
    await t.close();
  });

  it('answers a device with no key in its own sandbox, whatever X-Flights-Mode says', async () => {
    const saved = await asDevice(t, DEVICE, SAVE, { 'X-Flights-Mode': 'mock' });
    expect(saved.body).toEqual({
      data: { addFlight: { id: 'DAL671-KJFK-2026-11-27', saved: true } },
    });
    const own = await asDevice<Mine>(t, DEVICE, MINE, { 'X-Flights-Mode': 'live' });
    expect(ids(own.body.data)).toContain('DAL671-KJFK-2026-11-27');
    // Not in another device's, nor in the shared preview (a key, no header).
    const other = await asDevice<Mine>(t, OTHER, MINE);
    expect(ids(other.body.data)).not.toContain('DAL671-KJFK-2026-11-27');
    expect(ids((await t.preview<Mine>(MINE)).data)).not.toContain('DAL671-KJFK-2026-11-27');
    const rows = await t.app
      .get(Database)
      .db.execute<{ data_source: string }>(
        sql`select distinct data_source from saved_flights where seeded_on is null`,
      );
    // The device's own save is in its sandbox (the seeds are in each preview).
    expect(rows.rows).toEqual([{ data_source: `preview:${DEVICE}` }]);
    expect(await t.calls('live')).toBe(0);
  });

  it('refuses a header that isn’t a device id with BAD_INPUT, a 400', async () => {
    const bad = await asDevice(t, 'Dales-iPhone', MINE);
    expect(bad.status).toBe(400);
    expect(bad.body.errors?.[0]?.extensions).toMatchObject({ code: 'BAD_INPUT' });
    expect(bad.body.errors?.[0]?.message).toContain('32 lowercase hex characters');
  });

  it('lets a device register itself, and no other id', async () => {
    const own = await asDevice(t, DEVICE, register(DEVICE));
    expect(own.body).toEqual({ data: { registerDevice: { id: DEVICE } } });
    const other = await asDevice(t, DEVICE, register(OTHER));
    expect(other.body.errors).toEqual([
      expect.objectContaining({ extensions: { code: 'FORBIDDEN', previewOnly: true } }),
    ]);
  });

  it('holds a device to its requests a minute: RATE_LIMITED, a 429', async () => {
    expect(await codes(t, DEVICE, '203.0.113.2', 6)).toEqual([...oks(5), 'RATE_LIMITED']);
    const over = await asDevice(t, DEVICE, MINE, { client: '203.0.113.2' });
    expect(over.status).toBe(429);
    expect(over.body.errors?.[0]?.message).toBe(LIMIT_MESSAGES.device);
  });

  it('holds an address to its requests a minute, all its devices together', async () => {
    const first = await codes(t, DEVICE, '203.0.113.3', 4);
    const second = await codes(t, OTHER, '203.0.113.3', 5);
    expect([...first, ...second]).toEqual([...oks(8), 'RATE_LIMITED']);
    const over = await asDevice(t, OTHER, MINE, { client: '203.0.113.3' });
    expect(over.body.errors?.[0]?.message).toBe(LIMIT_MESSAGES.ip);
  });

  it('holds an address to its new sandboxes a day', async () => {
    const answers = [];
    for (const device of FOUR) {
      answers.push(...(await codes(t, device, '203.0.113.4', 1)));
    }
    expect(answers).toEqual(['ok', 'ok', 'ok', 'RATE_LIMITED']);
    const over = await asDevice(t, FOURTH, MINE, { client: '203.0.113.4' });
    expect(over.body.errors?.[0]?.message).toBe(LIMIT_MESSAGES.sandboxes);
    // One it has started still works, and so does the new one from elsewhere.
    expect(await codes(t, FIRST, '203.0.113.4', 1)).toEqual(['ok']);
    expect(await codes(t, FOURTH, '203.0.113.5', 1)).toEqual(['ok']);
  });

  it('serves a device its sandbox’s events with no key, not the shared preview’s', async () => {
    await t.app.listen(0, '127.0.0.1');
    const base = await t.app.getUrl();
    const aborting = new AbortController();
    const open = (device: string) =>
      fetch(`${base}/api/events`, {
        headers: { 'X-Deplane-Device': device, 'X-Test-Client': '203.0.113.6' },
        signal: aborting.signal,
      });
    expect((await open('not-a-device')).status).toBe(400);
    const events = await open(DEVICE);
    expect(events.status).toBe(200);
    const until = reading(events);
    expect(await until(/: connected\n\n/u)).toContain(': connected');
    t.app.get(ChangeFeed).publish('preview', ['flights']);
    t.app.get(ChangeFeed).publish(`preview:${DEVICE}`, ['phones']);
    const text = await until(/event: changed\ndata: .*\n\n/u);
    expect(text).toContain('"topics":["phones"]');
    expect(text).not.toContain('"flights"');
    aborting.abort();
  });
});
