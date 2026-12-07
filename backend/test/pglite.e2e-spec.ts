import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { Logger } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { z } from 'zod';

import type { PairingCommand, PairOutput } from '../src/pairing/output.js';

// DATABASE=pglite as main.ts and cli.ts run it (src/pglite/start.ts): the
// data in a directory, the app started, stopped and started again on it, and
// the CLI beside the running server (through server.json) and without one.
//
// The app's modules are imported once, after the environment says pglite
// (ConfigModule reads DATABASE_URL when app.module.ts is imported, so the
// restart listens on the same port); the CLI gets a fresh copy of its own
// (vi.resetModules), as its own process would.

const NOON_SFO = new Date('2026-11-27T20:00:00Z');

// The pairing commands' --json (all of it: test/pairing-cli.e2e-spec.ts).
const Created = z.strictObject({
  id: z.string(),
  code: z.string(),
  link: z.string(),
  ticket: z.string().nullable(),
  url: z.string().nullable(),
  expiresAt: z.string(),
});
const Status = z.strictObject({
  id: z.string(),
  expiresAt: z.string(),
  redeemedAt: z.string().nullable(),
  deviceName: z.string().nullable(),
});
const Devices = z.array(z.object({ name: z.string() }));

/** A port nothing listens on now. */
async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  await new Promise((resolve) => {
    server.close(resolve);
  });
  if (address === null || typeof address === 'string') {
    throw new Error('Not a TCP address');
  }
  return address.port;
}

async function appModules() {
  const [{ startServerDatabase }, { AppModule }, { setUp }, { Clock }] = await Promise.all([
    import('../src/pglite/start.js'),
    import('../src/app.module.js'),
    import('../src/app.setup.js'),
    import('../src/clock.js'),
  ]);
  return { startServerDatabase, AppModule, setUp, Clock };
}
let modules: Awaited<ReturnType<typeof appModules>> | undefined;

/** One process's worth of the app, on PGLITE_DIR. */
async function startPgliteApp(port: number): Promise<NestExpressApplication> {
  // A new process's environment: the last one's server's URL isn't in it.
  delete process.env.DATABASE_URL;
  // The database first, then the app module (main.ts's order).
  // (The same copy of start.ts as the app's, whose closeServed closes it.)
  const { startServerDatabase } = modules ?? (await import('../src/pglite/start.js'));
  const database = await startServerDatabase(undefined, { port });
  if (database === undefined) {
    throw new Error('Not in PGlite mode');
  }
  modules ??= await appModules();
  const { AppModule, setUp, Clock } = modules;
  const moduleFixture = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(Clock)
    .useValue(
      new (class extends Clock {
        override now(): Date {
          return new Date(NOON_SFO);
        }
      })(),
    )
    .compile();
  const app = setUp(moduleFixture.createNestApplication<NestExpressApplication>());
  await app.init();
  // The start's backup, if one's due, written before the test looks.
  await database.startBackups().settled();
  return app;
}

/** `cli <args>`, as cli.ts runs it: what it printed to stdout. */
async function cli(args: string[]): Promise<string> {
  vi.resetModules();
  const { startCliDatabase } = await import('../src/pglite/start.js');
  const { closeServed } = await import('../src/pglite/served.js');
  const { runApiKeysCli } = await import('../src/core/api-keys/index.js');
  const { EnvSchema } = await import('../src/env.js');
  const { ScopeSchema } = await import('../src/api-keys/api-key.js');
  const out: string[] = [];
  // What it tells the person (its stderr), kept out of the test's output.
  const err: string[] = [];
  const log = vi.spyOn(console, 'log').mockImplementation((line: unknown) => {
    out.push(String(line));
  });
  const error = vi.spyOn(console, 'error').mockImplementation((line: unknown) => {
    err.push(String(line));
  });
  const table = vi.spyOn(console, 'table').mockImplementation((rows: unknown) => {
    out.push(JSON.stringify(rows));
  });
  // The CLI's own process: without the server's DATABASE_URL, until it finds it.
  const serverUrl = process.env.DATABASE_URL;
  delete process.env.DATABASE_URL;
  try {
    await startCliDatabase();
    // With a server running, its socket: never the data opened a second time.
    if (serverUrl !== undefined) {
      expect(process.env.DATABASE_URL).toBe(serverUrl);
    }
    await runApiKeysCli({ envSchema: EnvSchema, scopes: ScopeSchema, args });
  } finally {
    await closeServed();
    if (serverUrl === undefined) {
      delete process.env.DATABASE_URL;
    } else {
      process.env.DATABASE_URL = serverUrl;
    }
    log.mockRestore();
    error.mockRestore();
    table.mockRestore();
  }
  expect(err.join('\n')).not.toMatch(/error/iu);
  return out.join('\n');
}

/** `cli pair|pairing|devices … --json`, as cli.ts runs it: its one line on stdout, as `T`. */
async function pairingCli<T>(schema: z.ZodType<T>, command: PairingCommand, args: string[]) {
  vi.resetModules();
  const { startCliDatabase } = await import('../src/pglite/start.js');
  const { closeServed } = await import('../src/pglite/served.js');
  const { runJson } = await import('../src/pairing/output.js');
  const stdout: string[] = [];
  const serverUrl = process.env.DATABASE_URL;
  delete process.env.DATABASE_URL;
  try {
    const work = async (output: PairOutput) => {
      await startCliDatabase();
      try {
        // After the database, as cli.ts: its ConfigModule reads DATABASE_URL when imported.
        const { runPairingCommand } = await import('../src/pairing/cli.js');
        await runPairingCommand(command, args, output);
      } finally {
        await closeServed();
      }
    };
    const out = (line: string) => {
      stdout.push(line);
    };
    expect(await runJson(work, { out, err: () => {} })).toBe(0);
    expect(stdout).toHaveLength(1);
    return schema.parse(JSON.parse(stdout.join('')));
  } finally {
    // The CLI's logger (pairing/cli.ts) is Nest's global one from now on: in
    // its own process that's all there is, but here the server's pool would
    // warn through it, to the test's output, when the server stops. A later
    // start's setUp puts its own logger back.
    Logger.overrideLogger(false);
    if (serverUrl === undefined) {
      delete process.env.DATABASE_URL;
    } else {
      process.env.DATABASE_URL = serverUrl;
    }
  }
}

const gql = async (
  app: NestExpressApplication,
  key: string,
  query: string,
  variables: Record<string, unknown> = {},
) => {
  const response = await request(app.getHttpServer())
    .post('/graphql')
    .set('Authorization', `Bearer ${key}`)
    .send({ query, variables });
  // The test's own query's shape.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  return response.body as { data: Record<string, never>; errors?: unknown[] };
};

// Three PGlites started (two app starts and a CLI's), a few seconds each on CI.
describe('DATABASE=pglite (e2e)', { timeout: 120_000 }, () => {
  let dir: string;
  const before = { ...process.env };

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'deplane-pglite-'));
    // Not the tests' shared Postgres (test/support/database.ts): this file's own.
    delete process.env.DATABASE_URL;
    process.env.DATABASE = 'pglite';
    process.env.PGLITE_DIR = join(dir, 'pglite');
  });

  afterAll(() => {
    process.env = before;
    rmSync(dir, { recursive: true, force: true });
  });

  it('keeps its data across a restart, and shares it with the CLI', async () => {
    const pglite = join(dir, 'pglite');
    const port = await freePort();
    const first = await startPgliteApp(port);
    const { ServerFile } = await import('../src/pglite/announce.js');
    const server = ServerFile.parse(JSON.parse(readFileSync(join(pglite, 'server.json'), 'utf8')));
    expect(server.pid).toBe(process.pid);
    expect(readFileSync(join(pglite, 'deplane.lock'), 'utf8').trim()).toBe(String(process.pid));
    expect(process.env.DATABASE_URL).toBe(
      `postgres://postgres@127.0.0.1:${String(server.port)}/postgres`,
    );
    // The first start's backup, beside the data.
    expect(readdirSync(join(dir, 'backups'))).toEqual([
      expect.stringMatching(/^deplane-.*\.tar\.gz$/u),
    ]);

    // A key from the CLI, through the running server's socket.
    const key = (await cli(['api-keys', 'create', '--name', 'cli', '--scope', 'flights'])).trim();
    expect(key).toMatch(/^sk_/u);
    expect(process.env.DATABASE_URL).toBe(
      `postgres://postgres@127.0.0.1:${String(server.port)}/postgres`,
    );

    // A flight saved, on the fake provider.
    const found = await gql(
      first,
      key,
      `{ flightsByNumber(airline: "UA", number: "2106", on: "2026-11-27") { id } }`,
    );
    const id = (found.data.flightsByNumber as { id: string }[])[0]?.id;
    expect(id).toBeDefined();
    const saved = await gql(first, key, 'mutation($id: ID!) { addFlight(id: $id) { saved } }', {
      id,
    });
    expect(saved).toEqual({ data: { addFlight: { saved: true } } });

    // A pairing code as the Mac app makes one (--json), through the server's
    // socket, redeemed over HTTP, and its status flipped.
    const made = await pairingCli(Created, 'pair', ['--json', '--name', 'mac']);
    const status = ['status', made.id, '--json'];
    expect(await pairingCli(Status, 'pairing', status)).toEqual({
      id: made.id,
      expiresAt: made.expiresAt,
      redeemedAt: null,
      deviceName: null,
    });
    await request(first.getHttpServer())
      .post('/api/pair')
      .send({ code: made.code, deviceName: 'iPhone' })
      .expect(200);
    const redeemed = await pairingCli(Status, 'pairing', status);
    expect(redeemed.deviceName).toBe('iPhone');
    expect(redeemed.redeemedAt).not.toBeNull();

    // Stopped as SIGTERM stops it: the lock and server.json gone.
    await first.close();
    expect(existsSync(join(pglite, 'server.json'))).toBe(false);
    expect(existsSync(join(pglite, 'deplane.lock'))).toBe(false);

    // Started again: the flight and the key are still there.
    const second = await startPgliteApp(port);
    const again = await gql(second, key, 'query($id: ID!) { flight(id: $id) { id saved } }', {
      id,
    });
    expect(again).toEqual({ data: { flight: { id, saved: true } } });
    await second.close();
    expect(existsSync(join(pglite, 'deplane.lock'))).toBe(false);

    // No server: the CLI opens the data itself, and lets go of it.
    delete process.env.DATABASE_URL;
    const listed = await cli(['api-keys', 'list']);
    expect(listed).toContain('"name":"cli"');
    expect(existsSync(join(pglite, 'deplane.lock'))).toBe(false);
    // And so does a pairing command with --json: the redeem's still there.
    expect(await pairingCli(Status, 'pairing', status)).toEqual(redeemed);
    const devices = await pairingCli(Devices, 'devices', ['--json']);
    expect(devices.map((device) => device.name)).toContain('phone: iPhone');
    expect(existsSync(join(pglite, 'deplane.lock'))).toBe(false);
    // Only the one backup: the second start's newest was under a day old.
    expect(readdirSync(join(dir, 'backups'))).toHaveLength(1);
  });
});
