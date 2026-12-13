import { sql } from 'drizzle-orm';
import request from 'supertest';

import { FETCH_SPACING_MS } from '../src/airport-layouts/airport-layouts.service.js';
import { airportLayouts } from '../src/airport-layouts/airport-layouts.table.js';
import { LAYOUT_AIRPORTS } from '../src/airport-layouts/airports.js';
import { normalizeLayout } from '../src/airport-layouts/normalize.js';
import { Database } from '../src/core/database/index.js';
import { JobTasks } from '../src/jobs/tasks.service.js';
import { startApp, type TestApp } from './support/app.js';
import { OVERPASS_FIXTURE } from './support/overpass-fixture.js';

// How the airports' layouts go easy on Overpass and on the phone: the due
// airports' fetches queued a few minutes apart, in one queue, and GraphQL's
// answers (a layout is hundreds of KB) compressed for a client that accepts it.

const JOBS = sql`select key, run_at, queue_name from graphile_worker.jobs
  where task_identifier = 'refresh-airport-layout' order by run_at`;

/** The gaps between successive times. */
const gaps = (times: number[]): number[] =>
  times.slice(1).map((time, index) => time - (times[index] ?? time));

describe('airport layouts, delivered (e2e)', () => {
  let t: TestApp;

  beforeEach(async () => {
    t = await startApp();
  });

  afterEach(async () => {
    await t.close();
  });

  it('queues the airports due a few minutes apart, in one queue, so Overpass gets one request at a time', async () => {
    const database = t.app.get(Database);
    expect(await t.app.get(JobTasks).checkLayouts()).toBe(true);
    const { rows } = await database.db.execute<{
      key: string;
      run_at: Date | string;
      queue_name: string;
    }>(JOBS);
    expect(rows.map((row) => row.key)).toEqual(LAYOUT_AIRPORTS.map((icao) => `layout:${icao}`));
    expect(new Set(rows.map((row) => row.queue_name))).toEqual(new Set(['airport-layouts']));
    expect(gaps(rows.map((row) => new Date(row.run_at).getTime()))).toEqual(
      Array.from({ length: LAYOUT_AIRPORTS.length - 1 }, () => FETCH_SPACING_MS),
    );
    // Queued again (a restart), they're replaced, not added.
    await t.app.get(JobTasks).checkLayouts();
    expect((await database.db.execute(JOBS)).rows).toHaveLength(LAYOUT_AIRPORTS.length);
  });

  it('compresses GraphQL’s answers for a client that accepts it, br or gzip', async () => {
    const { layout, dataAsOf } = normalizeLayout(OVERPASS_FIXTURE);
    await t.app
      .get(Database)
      .db.insert(airportLayouts)
      .values({ icao: 'KJFK', layout, dataAsOf, fetchedAt: t.clock.now() });
    const query = `{ flightsByNumber(airline: "DL", number: "671", on: "2026-11-27") {
      origin { layout {
        terminals { id name rings hasGates } aprons { id rings }
        gates { id ref terminal coordinates { latitude longitude } }
        jetBridges { id points } runways { id points } taxiways { id points }
      } }
    } }`;
    const post = (encoding: string) =>
      request(t.app.getHttpServer())
        .post('/graphql')
        .set('Authorization', `Bearer ${t.key}`)
        .set('Accept-Encoding', encoding)
        .send({ query });
    const plain = await post('identity');
    expect(plain.headers['content-encoding']).toBeUndefined();
    expect(plain.body).toHaveProperty('data.flightsByNumber.0.origin.layout.gates');
    // Over compression's 1 KB threshold.
    expect(plain.text.length).toBeGreaterThan(1024);
    const br = await post('br, gzip');
    expect(br.headers['content-encoding']).toBe('br');
    expect(br.body).toEqual(plain.body);
    const gzip = await post('gzip');
    expect(gzip.headers['content-encoding']).toBe('gzip');
    expect(gzip.body).toEqual(plain.body);
  });
});
