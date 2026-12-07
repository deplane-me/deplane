import type { Server } from 'node:http';

import { ApnsClient, serverKeyOf, signedHeaders } from '@deplane/apns';
import { ApnsStub, KEY_ID, TEAM_ID } from '@deplane/apns/stub';

import type { RelayConfig } from '../src/config.js';
import { createRelay, type RelayOptions } from '../src/server.js';

// The relay on this machine for a spec file, sending to the local APNs stub
// with a clock the test moves: `relayHarness()` in a describe registers the
// hooks that start and stop them, and returns what the tests use.

export const TOPIC = 'me.deplane.app';
export const TOKEN = 'ab'.repeat(32);
export const OTHER = 'cd'.repeat(32);
/** The default limits; a test spreads them and changes one. */
export const LIMITS = {
  perIp: 120,
  perToken: 30,
  testPerToken: 3,
  perServer: 600,
  handlesPerToken: 20,
};
/** The relay's handle key in the tests: made up. */
export const HANDLE_KEY = Buffer.alloc(32, 7);
/** Two servers' signing seeds (hex), made up. */
export const SERVER_SEED = '11'.repeat(32);
export const OTHER_SERVER_SEED = '22'.repeat(32);

/** A push as a backend sends it, with `fields` changed. */
export const push = (fields: Record<string, unknown> = {}) => ({
  token: TOKEN,
  environment: 'development',
  pushType: 'alert',
  topic: TOPIC,
  priority: 10,
  collapseId: 'UAL60-KSFO-2026-11-27',
  payload: { aps: { alert: { title: 'UA 60', body: 'Gate C3' } } },
  ...fields,
});

/** A response's status and JSON body. */
export const answer = async (response: Response): Promise<{ http: number; body: unknown }> => ({
  http: response.status,
  body: await response.json(),
});

/** The settings a relay runs with in the tests, with `changes`. */
const configOf = (stub: ApnsStub, changes: Partial<RelayConfig>): RelayConfig => ({
  apns: { key: stub.key, keyId: KEY_ID, teamId: TEAM_ID, host: stub.url },
  topics: [TOPIC],
  port: 0,
  trustProxy: false,
  clientIpHeader: null,
  limits: LIMITS,
  handleKeys: [HANDLE_KEY],
  handleTtlDays: 60,
  // Most specs send raw tokens, the path old apps use; handles.spec.ts has
  // handles, and what the relay does with raw tokens off (its default).
  allowRawTokens: true,
  version: '7-abc1234',
  ...changes,
});

function close(server: Server | undefined): Promise<void> {
  return new Promise((resolve) => {
    if (server === undefined) {
      resolve();
      return;
    }
    server.close(() => {
      resolve();
    });
  });
}

class RelayHarness {
  readonly stub = new ApnsStub();
  client: ApnsClient | undefined;
  server: Server | undefined;
  url = '';
  /** The rate limits' clock, in ms: the test moves it. */
  clock = 0;
  lines: Record<string, unknown>[] = [];

  /** Before each test: the stub's client, and a relay with the default settings. */
  async setUp(): Promise<void> {
    this.stub.reset();
    this.clock = Date.parse('2026-12-01T12:00:00Z');
    this.lines = [];
    this.client = new ApnsClient({
      key: this.stub.key,
      keyId: KEY_ID,
      teamId: TEAM_ID,
      topic: TOPIC,
      host: this.stub.url,
      refuseApple: true,
    });
    await this.start();
  }

  async tearDown(): Promise<void> {
    this.client?.close();
    await close(this.server);
    this.server = undefined;
  }

  /** A relay with `changes` to its settings (and `sender` for the stub's client), replacing the one running. */
  async start(changes: Partial<RelayConfig> = {}, sender?: RelayOptions['sender']) {
    await close(this.server);
    const using = sender ?? this.client;
    if (using === undefined) {
      throw new Error('No APNs client yet: start in a test');
    }
    const server = createRelay({
      config: configOf(this.stub, changes),
      sender: using,
      now: () => this.clock,
      log: (line) => {
        this.lines.push(line);
      },
    });
    this.server = server;
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', resolve);
    });
    const address = server.address();
    const port = typeof address === 'object' && address !== null ? address.port : 0;
    this.url = `http://127.0.0.1:${String(port)}`;
  }

  post(path: string, body: unknown, headers: Record<string, string> = {}) {
    return fetch(`${this.url}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    });
  }

  /** A POST signed as a backend signs it, by the server with `seed`, at the harness's clock. */
  signedPost(path: string, body: unknown, seed = SERVER_SEED) {
    const text = typeof body === 'string' ? body : JSON.stringify(body);
    return this.post(
      path,
      text,
      signedHeaders(seed, { method: 'POST', path, body: text }, this.clock / 1000),
    );
  }

  /** A handle from this relay for `token`, for the server with `seed`. */
  async handleFor(token = TOKEN, seed = SERVER_SEED, environment = 'development'): Promise<string> {
    const response = await this.post('/v1/handles', {
      token,
      environment,
      server: serverKeyOf(seed).publicKey,
    });
    const body: unknown = await response.json();
    const handle =
      typeof body === 'object' && body !== null && 'handle' in body ? body.handle : undefined;
    if (typeof handle !== 'string') {
      throw new TypeError(`No handle:${JSON.stringify(body)}`);
    }
    return handle;
  }
}

/** A relay and its APNs stub for the describe it's called in, started and stopped around each test. */
export function relayHarness(): RelayHarness {
  const h = new RelayHarness();
  beforeAll(() => h.stub.start());
  afterAll(() => h.stub.stop());
  beforeEach(() => h.setUp());
  afterEach(() => h.tearDown());
  return h;
}
