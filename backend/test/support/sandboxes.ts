import { sql } from 'drizzle-orm';
import request from 'supertest';

import { Clock } from '../../src/clock.js';
import { Database } from '../../src/core/database/index.js';
import type { GqlBody, TestApp } from './app.js';

// A Preview Server's sandboxes as their phones use them (src/preview/,
// docs/api.md "Sandboxes"): requests with X-Deplane-Device and no key, each
// in `preview:<device>`. For the sandbox tests: a file sets PREVIEW_ONLY=on
// and the limits high (sandbox-env.ts) in its vi.hoisted.

/** Two phones' device ids (the app's per-server id: 32 lowercase hex), each its own sandbox. */
export const DEVICE_A = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaa01';
export const DEVICE_B = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbb02';
export const SANDBOX_A = `preview:${DEVICE_A}`;
export const SANDBOX_B = `preview:${DEVICE_B}`;

/** A GraphQL request from a device's sandbox, with no key; or, `device` null, the shared preview with none. */
export async function asDevice<T = Record<string, unknown>>(
  t: TestApp,
  device: string | null,
  query: string,
  variables: Record<string, unknown> = {},
): Promise<GqlBody<T>> {
  const call = request(t.app.getHttpServer()).post('/graphql');
  const response = await (device === null ? call : call.set('X-Deplane-Device', device)).send({
    query,
    variables,
  });
  // What the server answered, as the test says it is.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  return response.body as GqlBody<T>;
}

/** The first error's code, or 'ok'. */
export const codeOf = (body: GqlBody<unknown>): string => body.errors?.[0]?.extensions.code ?? 'ok';

/** registerDevice for a device, with an alert token and a start token of its own, everything on. */
export const registerIn = (t: TestApp, device: string, from: string | null = device) =>
  asDevice<{ registerDevice: { id: string } }>(
    t,
    from,
    `mutation($input: RegisterDeviceInput!) { registerDevice(input: $input) { id } }`,
    {
      input: {
        deviceId: device,
        environment: 'DEVELOPMENT',
        apnsToken: `${device}${device}`,
        startToken: `${device.slice(0, 8)}${'5'.repeat(56)}`,
        notifications: true,
        liveActivities: true,
      },
    },
  );

/** The ids of a sandbox's flights (myFlights' flights and past). */
export async function myFlightIds(t: TestApp, device: string): Promise<string[]> {
  const body = await asDevice<{ myFlights: { flights: { id: string }[]; past: { id: string }[] } }>(
    t,
    device,
    '{ myFlights { flights { id } past { id } } }',
  );
  return [...body.data.myFlights.flights, ...body.data.myFlights.past]
    .map((each) => each.id)
    .toSorted();
}

/** Rows of a table by data source, for a data source or several. */
export async function rowsIn(t: TestApp, table: string, dataSource: string): Promise<number> {
  const result = await t.app
    .get(Database)
    .db.execute<{ n: number }>(
      sql`select count(*)::int as n from ${sql.identifier(table)} where data_source = ${dataSource}`,
    );
  return result.rows[0]?.n ?? 0;
}

/**
 * An event stream's reader: what's arrived since the last call, until
 * `pattern` matches it or `ms` pass (a stream that's told nothing, whose
 * read never ends, included).
 */
export function streamOf(response: Response): (pattern: RegExp, ms: number) => Promise<string> {
  const reader = response.body?.getReader();
  const decoder = new TextDecoder();
  let text = '';
  let pending: Promise<ReadableStreamReadResult<Uint8Array>> | undefined;
  return async (pattern, ms) => {
    // Each call reads on from where the last stopped.
    text = '';
    if (reader === undefined) {
      return text;
    }
    const deadline = Date.now() + ms;
    while (!pattern.test(text) && Date.now() < deadline) {
      pending ??= reader.read();
      const timer = new Promise<undefined>((resolve) => {
        setTimeout(resolve, Math.max(0, deadline - Date.now()));
      });
      const read = await Promise.race([pending, timer]);
      if (read?.done === true) {
        return text;
      }
      if (read !== undefined) {
        pending = undefined;
        text += decoder.decode(read.value, { stream: true });
      }
    }
    return text;
  };
}

/** Sandboxes' clocks taken off the process's Clock and the table: a file's next test starts on the real one. */
export async function realClocks(t: TestApp, ...dataSources: string[]): Promise<void> {
  for (const dataSource of dataSources) {
    t.app.get(Clock).setWarp(dataSource, null);
  }
  await t.app
    .get(Database)
    .db.execute(sql`delete from aeroapi_mock.clock where data_source like 'preview:%'`);
}
