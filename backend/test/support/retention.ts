import { type SQL, sql } from 'drizzle-orm';

import { Database } from '../../src/core/database/index.js';
import { RetentionService } from '../../src/retention/retention.service.js';
import { aeroFlight, flights, UAL60_ID } from './aeroapi-fixtures.js';
import { AeroApiStub } from './aeroapi-stub.js';
import { startApp, type TestApp } from './app.js';

// The retention job's e2e tests' setup (flightaware-retention*.e2e-spec.ts):
// UA 60 saved from the AeroAPI stub at ADDED, then polled at POLLED in the
// air from a new gate, so every table the job clears has a row in it.

export const ADDED = Date.parse('2026-11-27T20:00:00Z');
export const POLLED = Date.parse('2026-11-28T13:31:00Z');
export const FLIGHT = 'UAL60-KSFO-2026-11-27';

export interface Retained {
  t: TestApp;
  stub: AeroApiStub;
  retention: RetentionService;
  /** Puts the clock at an instant. */
  at: (ms: number) => void;
  rows: (query: SQL) => Promise<Record<string, unknown>[]>;
  one: (query: SQL) => Promise<Record<string, unknown> | undefined>;
  count: (query: SQL) => Promise<number>;
  run: (query: SQL) => Promise<unknown>;
}

/** UA 60 saved at ADDED, then polled at POLLED, in the air from G94: a gate change, a tail, a codeshare, an inbound flight. */
async function trackUa60(t: TestApp, stub: AeroApiStub): Promise<void> {
  stub.on('/flights/UAL60', flights(aeroFlight({ gate_origin: 'G98', terminal_origin: '3' })));
  await t.gql(`mutation { addFlight(id: "${FLIGHT}") { id } }`);
  const airborne = aeroFlight({
    actual_out: '2026-11-28T07:01:00Z',
    actual_off: '2026-11-28T07:18:00Z',
    progress_percent: 40,
    gate_origin: 'G94',
    terminal_origin: '3',
    status: 'En Route / On Time',
  });
  stub.on(`/flights/${UAL60_ID}`, flights(airborne));
  t.clock.set(new Date(POLLED).toISOString());
  await t.poll();
}

/** The hooks that give each test a fresh app with UA 60 tracked; what the tests use. */
export function retained(port: number): Retained {
  const stub = new AeroApiStub();
  const state = { t: undefined as TestApp | undefined };
  const app = (): TestApp => {
    if (state.t === undefined) {
      throw new Error('No app: the hooks run it');
    }
    return state.t;
  };
  const db = () => app().app.get(Database).db;
  const rows = async (query: SQL) => (await db().execute(query)).rows;
  const one = async (query: SQL) => (await rows(query))[0];

  beforeAll(() => stub.start(port));
  afterAll(() => stub.stop());
  beforeEach(async () => {
    stub.reset();
    state.t = await startApp();
    await trackUa60(state.t, stub);
  });
  afterEach(async () => {
    // The tests' own airports and airlines, once nothing points at them.
    await db().execute(sql`truncate flight_legs cascade`);
    await db().execute(sql`delete from airports where icao like 'ZZZ%'`);
    await db().execute(sql`delete from airlines where icao like 'ZZ%'`);
    await app().close();
  });

  return {
    get t() {
      return app();
    },
    stub,
    get retention() {
      return app().app.get(RetentionService);
    },
    at: (ms) => {
      app().clock.set(new Date(ms).toISOString());
    },
    rows,
    one,
    count: async (query) =>
      Number((await one(sql`select count(*)::int as n from (${query}) q`))?.n ?? 0),
    run: (query) => db().execute(query),
  };
}
