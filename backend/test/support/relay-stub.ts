import { createServer, type Server } from 'node:http';

// A stand-in for a push relay (relay/README.md) for PUSH=relay's tests: it
// takes POST /v1/push, records each push, and answers it as the relay would
// (200 and its apns-id), unless a test has queued another answer; GET
// /health answers with its topics. `raw` answers something that isn't the
// relay's (a proxy's error page).

export interface RelayPush {
  /** A raw token (an app from before handles); else `handle`. */
  token?: string;
  /** With a raw token only: a handle holds its own. */
  environment?: string;
  handle?: string;
  pushType: string;
  topic: string;
  priority: number;
  collapseId?: string;
  payload: { aps: Record<string, unknown>; [key: string]: unknown };
  apnsId?: string;
}

type Queued = { status: number; body: unknown } | { status: number; raw: string };

export class RelayStub {
  readonly pushes: RelayPush[] = [];
  /** Each push's request as it came: its body's text and its headers, to check the signature. */
  readonly requests: { body: string; headers: Record<string, string | string[] | undefined> }[] =
    [];
  topics = ['me.deplane.app'];
  private readonly queued: Queued[] = [];
  private server: Server | undefined;
  /** Kept, so a stub stopped and started again is at the same address. */
  private port = 0;
  url = '';

  /** The next answers, in order: Apple's refusal as the relay passes it on. */
  refuse(status: number | null, reason: string, gone = false, retry = false): this {
    this.queued.push({ status: status ?? 502, body: { ok: false, status, reason, gone, retry } });
    return this;
  }

  /** The next answer is this, as it is (not JSON, say). */
  raw(status: number, text: string): this {
    this.queued.push({ status, raw: text });
    return this;
  }

  start(): Promise<void> {
    this.server = createServer((request, response) => {
      const chunks: Buffer[] = [];
      request.on('data', (chunk: Buffer) => {
        chunks.push(chunk);
      });
      request.on('end', () => {
        if (request.method === 'GET' && request.url === '/health') {
          response.writeHead(200, { 'content-type': 'application/json' });
          response.end(JSON.stringify({ ok: true, topics: this.topics, version: '7-abc1234' }));
          return;
        }
        if (request.method !== 'POST' || request.url !== '/v1/push') {
          response.writeHead(404).end();
          return;
        }
        const text = Buffer.concat(chunks).toString('utf8');
        // What the backend sends: the test reads it as the relay would.
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion
        const push = JSON.parse(text) as RelayPush;
        this.pushes.push(push);
        this.requests.push({ body: text, headers: request.headers });
        const answer = this.queued.shift() ?? {
          status: 200,
          body: { ok: true, status: 200, apnsId: push.apnsId },
        };
        response.writeHead(answer.status, { 'content-type': 'application/json' });
        response.end('raw' in answer ? answer.raw : JSON.stringify(answer.body));
      });
    });
    return new Promise((resolve) => {
      this.server?.listen(this.port, '127.0.0.1', () => {
        const address = this.server?.address();
        this.port = typeof address === 'object' && address !== null ? address.port : 0;
        this.url = `http://127.0.0.1:${String(this.port)}`;
        resolve();
      });
    });
  }

  stop(): Promise<void> {
    return new Promise((resolve) => {
      if (this.server === undefined) {
        resolve();
        return;
      }
      this.server.closeAllConnections();
      this.server.close(() => {
        resolve();
      });
    });
  }

  reset(): void {
    this.pushes.length = 0;
    this.requests.length = 0;
    this.queued.length = 0;
    this.topics = ['me.deplane.app'];
  }

  /** The pushes to one token or handle. */
  to(token: string): RelayPush[] {
    return this.pushes.filter((push) => (push.token ?? push.handle) === token);
  }

  /** The alerts to one token (not its silent refreshes). */
  alerts(token: string): RelayPush[] {
    return this.to(token).filter((push) => push.pushType === 'alert');
  }

  /** The silent refreshes (pushType background) to one token. */
  refreshes(token: string): RelayPush[] {
    return this.to(token).filter((push) => push.pushType === 'background');
  }
}

/** A stub started, and the app's PUSH pointed at it: for a test file's vi.hoisted, before the app loads. */
export async function startRelayStub(): Promise<RelayStub> {
  const stub = new RelayStub();
  await stub.start();
  process.env.PUSH = 'relay';
  process.env.PUSH_RELAY_URL = `${stub.url}/`;
  return stub;
}
