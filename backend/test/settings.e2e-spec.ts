import { sql } from 'drizzle-orm';

import { Database } from '../src/core/database/index.js';
import { ChangeFeed } from '../src/events/change-feed.js';
import { ServerSettings } from '../src/providers/settings/settings.service.js';
import { AeroApiStub } from './support/aeroapi-stub.js';
import { startApp, type TestApp } from './support/app.js';

// Settings' FlightAware key and spend caps, changed at runtime
// (setFlightAwareKey, setSpendCaps), kept over the environment's, used by
// the next call, and recorded in the trail without the key. AeroAPI is the
// stub (never FlightAware).
const { port } = vi.hoisted(() => {
  const chosen = 20_000 + ((process.pid + 11) % 20_000);
  process.env.RATE_LIMIT_PER_MINUTE = '1000';
  process.env.FLIGHT_PROVIDER = 'aeroapi';
  process.env.AEROAPI_KEY = 'environment-key-0b5e';
  process.env.AEROAPI_BASE_URL = `http://127.0.0.1:${chosen}/aeroapi`;
  process.env.AEROAPI_MONTHLY_CAP_USD = '5';
  process.env.AEROAPI_DAILY_CAP_USD = '2';
  process.env.AEROAPI_HOURLY_CAP_USD = '0.5';
  return { port: chosen };
});

const SAVED = 'saved-key-from-settings-8Q2c';
const SETTINGS = `{ flightAwareSettings { keySet keyHint keySource environmentKeySet }
  spendCaps { monthlyCapUsd dailyCapUsd hourlyCapUsd } }`;
const SET_KEY = `mutation ($key: String) { setFlightAwareKey(key: $key) { keyHint keySource environmentKeySet } }`;
const SET_CAPS = `mutation ($monthly: Float, $daily: Float, $hourly: Float) {
  setSpendCaps(monthlyCapUsd: $monthly, dailyCapUsd: $daily, hourlyCapUsd: $hourly) {
    monthlyCapUsd dailyCapUsd hourlyCapUsd } }`;

interface Settings {
  keySet: boolean;
  keyHint: string | null;
  keySource: string | null;
  environmentKeySet: boolean;
  monthlyCapUsd: number;
  dailyCapUsd: number;
  hourlyCapUsd: number;
}

describe('Settings’ key and caps (e2e)', () => {
  const stub = new AeroApiStub();
  let t: TestApp;

  beforeAll(() => stub.start(port));
  afterAll(() => stub.stop());

  beforeEach(async () => {
    stub.reset();
    t = await startApp();
  });

  afterEach(async () => {
    // The next app reads what's saved as it starts, before startApp empties the tables.
    await t.app.get(Database).db.execute(sql`delete from server_settings`);
    await t.close();
  });

  /** Settings' key and its caps, together. */
  const settings = async (): Promise<Settings> => {
    const { data } = await t.gql<{
      flightAwareSettings: Omit<Settings, 'monthlyCapUsd' | 'dailyCapUsd' | 'hourlyCapUsd'>;
      spendCaps: Pick<Settings, 'monthlyCapUsd' | 'dailyCapUsd' | 'hourlyCapUsd'>;
    }>(SETTINGS);
    return { ...data.flightAwareSettings, ...data.spendCaps };
  };
  const events = async () =>
    (
      await t.app.get(Database).db.execute<{
        kind: string;
        data_source: string;
        summary: string;
        detail: unknown;
      }>(sql`select kind, data_source, summary, detail from audit_events where kind = 'settings.changed' order by id`)
    ).rows;
  const search = () =>
    t.gql('{ flightsByNumber(airline: "UA", number: "60", on: "2026-11-27") { id } }');

  it('starts as the environment says, the key shown only by its last 4', async () => {
    expect(await settings()).toEqual({
      keySet: true,
      keyHint: '…0b5e',
      keySource: 'ENVIRONMENT',
      environmentKeySet: true,
      monthlyCapUsd: 5,
      dailyCapUsd: 2,
      hourlyCapUsd: 0.5,
    });
    // The caps on their own, as Settings' Spend caps group reads them.
    const caps = await t.gql<{ spendCaps: Partial<Settings> }>(
      '{ spendCaps { monthlyCapUsd dailyCapUsd hourlyCapUsd } }',
    );
    expect(caps.data.spendCaps).toEqual({ monthlyCapUsd: 5, dailyCapUsd: 2, hourlyCapUsd: 0.5 });
    // Who live's flight data comes from, named for a client to show.
    const named = await t.gql<{
      serverInfo: { flightData: unknown };
      usage: { flightData: unknown };
    }>('{ serverInfo { flightData { id name madeUp } } usage { flightData { id name madeUp } } }');
    const flightAware = { id: 'aeroapi', name: 'FlightAware', madeUp: false };
    expect(named.data).toEqual({
      serverInfo: { flightData: flightAware },
      usage: { flightData: flightAware },
    });
  });

  it('saves a key every call uses from then on, and forgets it again', async () => {
    const saved = await t.gql<{ setFlightAwareKey: Partial<Settings> }>(SET_KEY, {
      key: ` ${SAVED} `,
    });
    expect(saved.errors).toBeUndefined();
    // The environment's key is still there to fall back to (Settings' Remove Key says so).
    expect(saved.data.setFlightAwareKey).toEqual({
      keyHint: '…8Q2c',
      keySource: 'SAVED',
      environmentKeySet: true,
    });
    await search();
    expect(stub.requests.map((each) => each.apiKey)).toContain(SAVED);
    // The calls are FlightAware's, named as the API names it.
    const calls = await t.gql<{ usage: { flightData: { name: string } } }>(
      '{ usage { flightData { name } } }',
    );
    expect(calls.data.usage.flightData.name).toBe('FlightAware');
    expect(stub.requests.map((each) => each.apiKey)).not.toContain('environment-key-0b5e');

    // Test Key with no key tests the one in use.
    stub.reset();
    await t.gql('mutation { testFlightAwareKey { outcome } }');
    expect(stub.requests.map((each) => each.apiKey)).toEqual([SAVED]);

    const forgotten = await t.gql<{ setFlightAwareKey: Partial<Settings> }>(SET_KEY, {
      key: null,
    });
    expect(forgotten.data.setFlightAwareKey).toEqual({
      keyHint: '…0b5e',
      keySource: 'ENVIRONMENT',
      environmentKeySet: true,
    });
    // In the trail: never the key.
    const changes = await events();
    expect(changes.map((each) => each.summary)).toEqual([
      'FlightAware key changed (…8Q2c)',
      'FlightAware key forgotten: back to the environment’s',
    ]);
    expect(changes.every((each) => each.data_source === 'live')).toBe(true);
    expect(JSON.stringify(changes)).not.toContain(SAVED);
  });

  it('refuses something that can’t be a key', async () => {
    const answer = await t.gql(SET_KEY, { key: 'two words' });
    expect(answer.errors?.[0]).toMatchObject({ extensions: { code: 'BAD_INPUT' } });
    expect((await settings()).keySource).toBe('ENVIRONMENT');
  });

  it('changes the caps, which usage and the ledger hold to at once', async () => {
    const changed = await t.gql<{ setSpendCaps: Partial<Settings> }>(SET_CAPS, {
      monthly: 10,
      hourly: 0.25,
    });
    expect(changed.errors).toBeUndefined();
    expect(changed.data.setSpendCaps).toEqual({
      monthlyCapUsd: 10,
      dailyCapUsd: 2,
      hourlyCapUsd: 0.25,
    });
    const usage = await t.gql<{
      usage: { caps: { monthlyCapUsd: number; dailyCapUsd: number; hourlyCapUsd: number } };
    }>('{ usage { caps { monthlyCapUsd dailyCapUsd hourlyCapUsd } } }');
    expect(usage.data.usage.caps).toEqual({
      monthlyCapUsd: 10,
      dailyCapUsd: 2,
      hourlyCapUsd: 0.25,
    });
    expect((await events()).map((each) => each.summary)).toEqual([
      'Monthly cap $5.00 → $10.00, Hourly cap $0.50 → $0.25',
    ]);

    // An hourly cap of a tenth of a cent: the next search is held back.
    await t.gql(SET_CAPS, { hourly: 0.001 });
    await t.app.get(Database).db.execute(
      sql`insert into provider_calls (data_source, provider, endpoint, purpose, status, pages, cost_usd, called_at)
            values ('live', 'aeroapi', '/flights/{ident}', 'track', 'ok', 1, 0.005, '2026-11-27T19:50:00Z')`,
    );
    const held = await search();
    expect(held.errors?.[0]).toMatchObject({ extensions: { code: 'BUDGET_EXHAUSTED' } });
    expect(stub.requests).toEqual([]);
  });

  it('says what’s wrong with caps that don’t fit, and keeps the old ones', async () => {
    const answer = await t.gql(SET_CAPS, { daily: 6 });
    expect(answer.errors?.[0]).toMatchObject({
      extensions: { code: 'BAD_INPUT' },
      message: 'The daily cap can’t be more than the monthly cap.',
    });
    expect((await settings()).dailyCapUsd).toBe(2);
    expect(await events()).toEqual([]);
  });

  it('keeps what was saved over a restart', async () => {
    await t.gql(SET_CAPS, { monthly: 7.5 });
    await t.gql(SET_KEY, { key: SAVED });
    // As the app starts: what's saved, over the environment's.
    await t.app.get(ServerSettings).load();
    expect(await settings()).toMatchObject({
      keyHint: '…8Q2c',
      keySource: 'SAVED',
      monthlyCapUsd: 7.5,
      dailyCapUsd: 2,
    });
  });

  it('is told as a usage change, so pages showing the caps read them again', async () => {
    const told = new Promise<string[]>((resolve) => {
      t.app.get(ChangeFeed).subscribe({ changed: resolve, end: vi.fn<() => void>() });
    });
    await t.gql(SET_CAPS, { monthly: 6 });
    expect(await told).toEqual(['audit', 'usage']);
  });
});
