import { sql } from 'drizzle-orm';
import request from 'supertest';

import { ApiKeysService } from '../src/core/api-keys/index.js';
import { Database } from '../src/core/database/index.js';
import { startApp, type TestApp } from './support/app.js';
import { addFlight, byNumber } from './support/queries.js';

// Which API key a provider call and an audit event were for
// (provider_calls.api_key_id, audit_events.api_key_id; audit/scope.ts): a
// GraphQL request's key, its id only; null for a poll and for a request with
// no key (open access).
vi.hoisted(() => {
  process.env.OPEN_ACCESS = 'on';
});

const ID = 'UAL2012-KEWR-2026-11-27';

type Row = { id: number; api_key_id: string | null };

const keysOf = (rows: Row[]) => new Set(rows.map((row) => row.api_key_id));
const after = (rows: Row[], id: number) => rows.filter((row) => row.id > id);
const lastId = (rows: Row[]) => rows.at(-1)?.id ?? 0;

describe('attribution to API keys (e2e)', () => {
  let t: TestApp;
  let keyId: string | undefined;

  const calls = async () =>
    (
      await t.app
        .get(Database)
        .db.execute<Row>(sql`select id::int as id, api_key_id from provider_calls order by id`)
    ).rows;
  const events = async () =>
    (
      await t.app
        .get(Database)
        .db.execute<Row>(sql`select id::int as id, api_key_id from audit_events order by id`)
    ).rows;

  beforeEach(async () => {
    t = await startApp();
    keyId = (await t.app.get(ApiKeysService).authenticate(t.key))?.id;
  });

  afterEach(async () => {
    await t.close();
  });

  it('records a keyed search’s and addFlight’s calls and events as the key’s, and a poll’s as no one’s', async () => {
    t.clock.set('2026-11-27T18:00:00Z');
    expect((await byNumber(t, 'UA', '2012')).errors).toBeUndefined();
    expect((await addFlight(t, ID)).errors).toBeUndefined();
    const requestCalls = await calls();
    const requestEvents = await events();
    expect(requestCalls.length).toBeGreaterThan(0);
    expect(requestEvents.length).toBeGreaterThan(0);
    expect(keysOf(requestCalls)).toEqual(new Set([keyId]));
    expect(keysOf(requestEvents)).toEqual(new Set([keyId]));

    t.clock.set('2026-11-27T19:30:00Z');
    expect(await t.poll()).toBe(1);
    const pollCalls = after(await calls(), lastId(requestCalls));
    const pollEvents = after(await events(), lastId(requestEvents));
    expect(pollCalls.length).toBeGreaterThan(0);
    expect(pollEvents.length).toBeGreaterThan(0);
    expect(keysOf(pollCalls)).toEqual(new Set([null]));
    expect(keysOf(pollEvents)).toEqual(new Set([null]));
  });

  it('records a request with no key (open access) as no one’s', async () => {
    t.clock.set('2026-11-27T18:00:00Z');
    const response = await request(t.app.getHttpServer())
      .post('/graphql')
      .send({ query: `mutation($id: ID!) { addFlight(id: $id) { id } }`, variables: { id: ID } });
    expect(response.body).toMatchObject({ data: { addFlight: { id: ID } } });
    expect((await calls()).length).toBeGreaterThan(0);
    expect(keysOf(await calls())).toEqual(new Set([null]));
    expect(keysOf(await events())).toEqual(new Set([null]));
  });
});
