import { sql } from 'drizzle-orm';

import { Database } from '../src/core/database/index.js';
import { AeroApiStub } from './support/aeroapi-stub.js';
import { startApp, type TestApp } from './support/app.js';

// Settings' Test Key: testFlightAwareKey tries a key on AeroAPI's free GET
// /account/usage, against the stub (never FlightAware), on the fake
// provider: a key is tested before switching to it.
const { port } = vi.hoisted(() => {
  const chosen = 20_000 + ((process.pid + 7) % 20_000);
  process.env.RATE_LIMIT_PER_MINUTE = '1000';
  process.env.FLIGHT_PROVIDER = 'fake';
  process.env.AEROAPI_KEY = 'configured-key-0b5e';
  process.env.AEROAPI_BASE_URL = `http://127.0.0.1:${chosen}/aeroapi`;
  return { port: chosen };
});

const GIVEN = 'given-key-7f3a9c41';
const TEST = `mutation($key: String) { testFlightAwareKey(key: $key) {
  ok outcome httpStatus message monthCalls monthCostUsd } }`;

interface Answer {
  testFlightAwareKey: {
    ok: boolean;
    outcome: string;
    httpStatus: number | null;
    message: string;
    monthCalls: number | null;
    monthCostUsd: number | null;
  } | null;
}

const USAGE = {
  total_calls: 42,
  total_pages: 44,
  total_cost: 0.215,
  total_discount_cost: 0.215,
  total_successful_calls: 41,
  total_failed_calls: 1,
  resource_details: [],
};

describe('testFlightAwareKey (e2e, against a stub)', () => {
  const stub = new AeroApiStub();
  let t: TestApp;

  beforeAll(() => stub.start(port));
  afterAll(() => stub.stop());

  beforeEach(async () => {
    stub.reset();
    t = await startApp('2026-11-27T20:00:00Z');
  });

  afterEach(async () => {
    await t.close();
  });

  const test = (key?: string) => t.gql<Answer>(TEST, key === undefined ? {} : { key });

  /** provider_calls and the audit trail, as text, to look for the key in. */
  const recorded = async () => {
    const database = t.app.get(Database);
    const calls = await database.db.execute(
      sql`select endpoint, purpose, provider, data_source, status, http_status, cost_usd, error from provider_calls order by id`,
    );
    const events = await database.db.execute<{ kind: string; summary: string; detail: unknown }>(
      sql`select kind, summary, detail from audit_events order by id`,
    );
    return { calls: calls.rows, events: events.rows };
  };

  it('says a key FlightAware takes works, with its month’s usage, for $0 in the ledger', async () => {
    stub.on('/account/usage', { body: USAGE });
    const { data, errors } = await test(GIVEN);
    expect(errors).toBeUndefined();
    expect(data.testFlightAwareKey).toEqual({
      ok: true,
      outcome: 'ACCEPTED',
      httpStatus: 200,
      message: 'FlightAware accepted the key.',
      monthCalls: 42,
      monthCostUsd: 0.215,
    });
    // The given key, asking from the month's start.
    expect(stub.requests).toEqual([
      { path: '/account/usage', query: { start: '2026-11-01' }, apiKey: GIVEN },
    ]);
    const { calls, events } = await recorded();
    expect(calls).toEqual([
      {
        endpoint: '/account/usage',
        purpose: 'account',
        provider: 'aeroapi',
        data_source: 'live',
        status: 'ok',
        http_status: 200,
        cost_usd: 0,
        error: null,
      },
    ]);
    expect(events.map((event) => event.kind)).toEqual(['provider.call', 'settings.key_tested']);
    expect(events[0]?.summary).toContain('/account/usage (account): ok 200');
    expect(events[0]?.summary).toContain('$0.0000');
    // The Activity page's line: which key, and what FlightAware said.
    expect(events[1]).toMatchObject({
      summary: 'FlightAware key tested (one typed in): accepted',
      detail: { which: 'typed', outcome: 'accepted', httpStatus: 200, monthCostUsd: 0.215 },
    });
  });

  it('still tests with the month’s cap spent: it’s free', async () => {
    await t.app.get(Database).db.execute(
      sql`insert into provider_calls (data_source, provider, endpoint, purpose, status, pages, cost_usd, called_at)
          values ('live', 'aeroapi', '/flights/{ident}', 'track', 'ok', 1, 5, '2026-11-27T19:30:00Z')`,
    );
    stub.on('/account/usage', { body: USAGE });
    const { data, errors } = await test(GIVEN);
    expect(errors).toBeUndefined();
    expect(data.testFlightAwareKey?.ok).toBe(true);
  });

  it('tests the configured key when given none', async () => {
    stub.on('/account/usage', { body: USAGE });
    const { data } = await test();
    expect(data.testFlightAwareKey?.ok).toBe(true);
    expect(stub.requests.map((each) => each.apiKey)).toEqual(['configured-key-0b5e']);
  });

  it.each([401, 403])('says FlightAware refused the key (%i)', async (status) => {
    stub.on('/account/usage', {
      status,
      body: { title: 'Unauthorized', reason: 'UNAUTHORIZED', detail: 'Invalid API key', status },
    });
    const { data } = await test(GIVEN);
    expect(data.testFlightAwareKey).toEqual({
      ok: false,
      outcome: 'REFUSED',
      httpStatus: status,
      message: `FlightAware refused the key (${String(status)}).`,
      monthCalls: null,
      monthCostUsd: null,
    });
    const { calls } = await recorded();
    expect(calls).toMatchObject([{ status: 'error', http_status: status, cost_usd: 0 }]);
  });

  it('says it couldn’t reach FlightAware on another status, or no answer', async () => {
    stub.on('/account/usage', { status: 503, body: { title: 'Unavailable' } });
    const busy = await test(GIVEN);
    expect(busy.data.testFlightAwareKey).toMatchObject({
      ok: false,
      outcome: 'UNREACHABLE',
      httpStatus: 503,
      message: 'Couldn’t reach FlightAware: it answered 503.',
    });

    await stub.stop();
    try {
      t.clock.advance(5000);
      const { data } = await test(GIVEN);
      expect(data.testFlightAwareKey).toMatchObject({
        ok: false,
        outcome: 'UNREACHABLE',
        httpStatus: null,
      });
      expect(data.testFlightAwareKey?.message).toMatch(/^Couldn’t reach FlightAware: /u);
    } finally {
      await stub.start(port);
    }
    const { calls } = await recorded();
    expect(calls).toMatchObject([
      { status: 'error', http_status: 503, cost_usd: 0 },
      { status: 'error', http_status: null, cost_usd: 0 },
    ]);
  });

  it('never answers with, records or logs the key, even when FlightAware echoes it', async () => {
    stub.on('/account/usage', {
      status: 401,
      body: { title: 'Unauthorized', detail: `No such key: ${GIVEN}` },
    });
    const written: string[] = [];
    const capture = (chunk: unknown) => {
      written.push(String(chunk));
      return true;
    };
    vi.spyOn(process.stdout, 'write').mockImplementation(capture);
    vi.spyOn(process.stderr, 'write').mockImplementation(capture);
    let answer: string;
    try {
      answer = JSON.stringify(await test(GIVEN));
    } finally {
      vi.restoreAllMocks();
    }
    const { calls, events } = await recorded();
    expect(JSON.stringify(calls)).toContain('No such key: [key]');
    for (const text of [answer, JSON.stringify(calls), JSON.stringify(events), written.join('')]) {
      expect(text).not.toContain(GIVEN);
    }
  });

  it('allows one test every 5 seconds', async () => {
    stub.on('/account/usage', { body: USAGE });
    expect((await test(GIVEN)).data.testFlightAwareKey?.ok).toBe(true);
    t.clock.advance(4000);
    const again = await test(GIVEN);
    expect(again.errors?.[0]).toMatchObject({
      message: 'One key test every 5 seconds. Try again in a moment.',
      extensions: { code: 'RATE_LIMITED' },
    });
    t.clock.advance(1000);
    expect((await test(GIVEN)).data.testFlightAwareKey?.ok).toBe(true);
    expect(stub.requests).toHaveLength(2);
  });

  it('refuses a blank or malformed key without calling FlightAware', async () => {
    for (const key of ['  ', 'two words']) {
      const { errors } = await test(key);
      expect(errors?.[0]?.extensions.code).toBe('BAD_INPUT');
    }
    expect(stub.requests).toHaveLength(0);
  });
});
