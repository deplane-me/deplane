import type { NestExpressApplication } from '@nestjs/platform-express';
import { sql } from 'drizzle-orm';
import request from 'supertest';

import { setUp } from '../../src/app.setup.js';
import { Clock } from '../../src/clock.js';
import { ApiKeysService } from '../../src/core/api-keys/index.js';
import { Database } from '../../src/core/database/index.js';
import { JobWorker } from '../../src/jobs/worker.service.js';
import { appModule, type StartOptions } from './app-module.js';

export { CONDITIONS_ON } from './app-module.js';

/** A clock that only moves when told. */
class FixedClock extends Clock {
  constructor(private instant: Date) {
    super();
  }

  override now(): Date {
    return new Date(this.instant);
  }

  set(at: Date | string): void {
    this.instant = new Date(at);
  }

  advance(ms: number): void {
    this.instant = new Date(this.instant.getTime() + ms);
  }
}

// The app as production runs it (setUp, migrations, the seed), against the
// file's Postgres (database.ts), with a clock the test moves. The fake
// provider unless the file's env says otherwise.

// The jobs a test runs (poll, send) are run by Graphile Worker, which goes by
// Node's time (useNodeTime): while they run, Date is the test's clock,
// standing still. Overlapping runs (two pollers at once) share it.
let frozen = 0;

export async function atClock<T>(clock: FixedClock, work: () => Promise<T>): Promise<T> {
  if (frozen === 0) {
    vi.useFakeTimers({ toFake: ['Date'] });
  }
  frozen += 1;
  vi.setSystemTime(clock.now());
  try {
    return await work();
  } finally {
    frozen -= 1;
    if (frozen === 0) {
      vi.useRealTimers();
    }
  }
}

/** Fri 27 Nov 2026, noon in San Francisco. */
const NOON_SFO = '2026-11-27T20:00:00Z';

/**
 * A GraphQL answer, as the test says its data is. (Exported for the
 * helpers' inferred types: queries.ts.)
 *
 * @public
 */
export interface GqlBody<T> {
  data: T;
  errors?: { message: string; extensions: { code: string } }[];
}

// The caller names the shape of the data its query asks for.
// oxlint-disable-next-line typescript/no-unnecessary-type-parameters
export type Gql = <T = Record<string, unknown>>(
  query: string,
  variables?: Record<string, unknown>,
) => Promise<GqlBody<T>>;

export interface TestApp {
  app: NestExpressApplication;
  clock: FixedClock;
  /** A GraphQL request as the app sends it, in the live data source (no X-Flights-Mode). */
  gql: Gql;
  /** The same, with X-Flights-Mode: preview. */
  preview: Gql;
  /** The API key, for a test sending its own request. */
  key: string;
  /** The server's owner, whose `key` is (users/users.service.ts). */
  ownerId: string;
  /** The saved flights' poll jobs due at the clock, as a worker would run them. How many polled. */
  poll: () => Promise<number>;
  /** The outbox's send jobs due at the clock. How many were sent (tried). */
  send: () => Promise<number>;
  /** Provider calls recorded so far, in a data source or all. */
  calls: (dataSource?: string) => Promise<number>;
  close: () => Promise<void>;
}

/** Each test starts with no flights, calls, caches, keys or jobs (the seed stays). */
async function emptied(database: Database): Promise<void> {
  await database.db.execute(
    sql`truncate flight_legs, provider_calls, search_cache, airport_conditions, flight_positions, aircraft, preview_seeds, preview_sandboxes, api_keys, api_key_users, invites, invite_redemptions, invite_flights, devices, audit_events, pairing_codes, server_settings, airport_layouts, airport_layout_requests, layout_match_stats cascade`,
  );
  // The owner stays (the migration made it), as it named them; members a test made go.
  await database.db.execute(sql`delete from users where role <> 'owner'`);
  await database.db.execute(sql`update users set name = 'Owner'`);
  // The queue is Graphile's (worker.service.ts): its jobs, and its queues' locks.
  await database.db.execute(
    sql`truncate graphile_worker._private_jobs, graphile_worker._private_job_queues`,
  );
}

/** The server's owner's id (the migration made it: drizzle/0019_users.sql). */
async function ownerOf(database: Database): Promise<string> {
  const result = await database.db.execute<{ id: string }>(
    sql`select id from users where role = 'owner'`,
  );
  return result.rows[0]?.id ?? '';
}

export async function startApp(at = NOON_SFO, options: StartOptions = {}): Promise<TestApp> {
  const clock = new FixedClock(new Date(at));
  const moduleFixture = await appModule(clock, options);
  const app = setUp(moduleFixture.createNestApplication<NestExpressApplication>());
  await app.init();
  const database = app.get(Database);
  await emptied(database);
  const worker = app.get(JobWorker);
  const { key } = await app.get(ApiKeysService).create({ name: 'app', scopes: ['flights'] });
  const asking =
    (mode?: string): Gql =>
    async (query, variables) => {
      let call = request(app.getHttpServer())
        .post('/graphql')
        .set('Authorization', `Bearer ${key}`);
      if (mode !== undefined) {
        call = call.set('X-Flights-Mode', mode);
      }
      const response = await call.send({ query, variables });
      // What the server answered, as the test says it is.
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion
      return response.body as GqlBody<never>;
    };
  return {
    app,
    clock,
    gql: asking(),
    preview: asking('preview'),
    key,
    ownerId: await ownerOf(database),
    // The tasks by name (jobs.ts's POLL_TASK and PUSH_TASK).
    poll: () => atClock(clock, () => worker.runDue('poll-leg')),
    send: () => atClock(clock, () => worker.runDue('send-push')),
    calls: async (dataSource) => {
      const result = await database.db.execute<{ n: number }>(
        dataSource === undefined
          ? sql`select count(*)::int as n from provider_calls`
          : sql`select count(*)::int as n from provider_calls where data_source = ${dataSource}`,
      );
      return result.rows[0]?.n ?? 0;
    },
    close: () => app.close(),
  };
}
