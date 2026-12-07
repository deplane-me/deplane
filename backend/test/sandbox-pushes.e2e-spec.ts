import { sql } from 'drizzle-orm';

import { Database } from '../src/core/database/index.js';
import { startApp, type TestApp } from './support/app.js';
import { startDue } from './support/push.js';
import {
  asDevice,
  DEVICE_A,
  DEVICE_B,
  myFlightIds,
  registerIn,
  SANDBOX_A,
  SANDBOX_B,
} from './support/sandboxes.js';

// Pushes on a Preview Server (src/push/, through a push relay: support/relay-stub.ts):
// two sandboxes, each with its phone registered (alerts, Live Activities and
// push-to-start) and the same seeded flights, A with one more. Every push
// planned in a sandbox (the start window, alerts and Live Activity updates
// from its polls) goes to its own phone only, about its own flights only:
// the outbox rows of each name its phone alone, and the relay gets nothing
// about A's flight for B's phone.
const stub = await vi.hoisted(async () => {
  (await import('./support/sandbox-env.js')).sandboxEnv();
  const { startRelayStub } = await import('./support/relay-stub.js');
  return startRelayStub();
});

afterAll(async () => {
  await stub.stop();
});

/** In the fake's timetable, leaving within the start window, not in the seed: A's only. */
const EXTRA = 'UAL2113-KSFO-2026-11-27';
const STEP_MS = 10 * 60_000;

/** Each phone's tokens, as support/sandboxes.ts registers them. */
const tokensOf = (device: string) => [
  `${device}${device}`,
  `${device.slice(0, 8)}${'5'.repeat(56)}`,
];

/** The outbox, by data source and the phone each row is for. */
async function outboxPairs(t: TestApp) {
  const result = await t.app.get(Database).db.execute<{
    data_source: string;
    device_id: string;
    n: number;
  }>(sql`select data_source, device_id, count(*)::int as n from push_outbox
    group by data_source, device_id order by data_source, device_id`);
  return result.rows;
}

describe('pushes in a Preview Server’s sandboxes (e2e)', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await startApp();
    stub.reset();
    for (const device of [DEVICE_A, DEVICE_B]) {
      await myFlightIds(t, device);
      await registerIn(t, device);
    }
    await asDevice(t, DEVICE_A, `mutation { addFlight(id: "${EXTRA}") { id } }`);
    // Two hours of polls, the start window and the outbox, as the worker runs them.
    for (let step = 0; step < 12; step += 1) {
      t.clock.advance(STEP_MS);
      await t.poll();
      await startDue(t);
      await t.send();
    }
  });

  afterAll(async () => {
    await t.close();
  });

  it('queues each sandbox’s pushes for its own phone only', async () => {
    const pairs = await outboxPairs(t);
    expect(pairs.map((row) => [row.data_source, row.device_id])).toEqual([
      [SANDBOX_A, DEVICE_A],
      [SANDBOX_B, DEVICE_B],
    ]);
    expect(pairs.every((row) => row.n > 0)).toBe(true);
    const kinds = await t.app
      .get(Database)
      .db.execute<{ kind: string }>(
        sql`select distinct kind from push_outbox where data_source = ${SANDBOX_A} order by kind`,
      );
    // The start window's, the polls' alerts and silent refreshes: not just one kind.
    expect(kinds.rows.map((row) => row.kind)).toEqual(['alert', 'refresh', 'start']);
  });

  it('sends each phone only its own sandbox’s pushes, A’s own flight to A alone', () => {
    const [a, b] = [tokensOf(DEVICE_A), tokensOf(DEVICE_B)];
    // A raw token each (the phones register hex, not handles).
    const to = (tokens: string[]) =>
      stub.pushes.filter((push) => tokens.includes(String(push.token)));
    expect(to(a).length).toBeGreaterThan(0);
    expect(to(b).length).toBeGreaterThan(0);
    // Every push is to one of the two phones…
    expect(to(a).length + to(b).length).toBe(stub.pushes.length);
    // …and A's flight (its push-to-start, at least) reaches A's phone, never B's.
    expect(to(a).some((push) => JSON.stringify(push.payload).includes(EXTRA))).toBe(true);
    expect(to(b).filter((push) => JSON.stringify(push.payload).includes(EXTRA))).toEqual([]);
  });
});
