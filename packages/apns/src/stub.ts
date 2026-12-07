import { generateKeyPairSync, type KeyObject, verify } from 'node:crypto';
import {
  constants,
  createServer,
  type Http2Server,
  type IncomingHttpHeaders,
  type ServerHttp2Session,
} from 'node:http2';

// A stand-in for Apple's push service, over HTTP/2 (cleartext, on this
// machine), for the push tests (this package's, the backend's and the
// relay's): it takes POST /3/device/<token>, checks the provider token is
// signed by the key it made, records each push, and answers 200 unless a test
// has queued another answer for that token. The key is made when the stub is
// (never stored): APNS_KEY for the app. Tests only; nothing else imports it.

/** A push's body as APNs takes it: an `aps` dictionary, and the app's own keys. */
export interface StubBody {
  aps: Record<string, unknown>;
  [key: string]: unknown;
}

export interface StubPush {
  token: string;
  headers: Record<string, string>;
  body: StubBody;
  /** Whether the provider token verified against the stub's key, with the stub's key id and team. */
  signed: boolean;
}

export interface StubAnswer {
  status: number;
  reason?: string;
}

export const KEY_ID = 'TESTKEY123';
export const TEAM_ID = 'TESTTEAM12';

const decode = (part: string): unknown =>
  JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** A body as APNs would take it, or a throw (the test's push was malformed). */
function bodyOf(text: string): StubBody {
  const parsed: unknown = JSON.parse(text);
  if (!isRecord(parsed) || !isRecord(parsed.aps)) {
    throw new Error(`A push without an aps dictionary: ${text}`);
  }
  return { ...parsed, aps: parsed.aps };
}

/** Whether a provider token (bearer <JWT>) is ES256, the stub's key id and team, signed by `key`. */
function isSigned(authorization: string | undefined, key: KeyObject): boolean {
  const [scheme, jwt] = (authorization ?? '').split(' ');
  const [header, claims, signature] = (jwt ?? '').split('.');
  if (scheme !== 'bearer' || header === undefined || claims === undefined || !signature) {
    return false;
  }
  const head = decode(header);
  const body = decode(claims);
  return (
    isRecord(head) &&
    head.alg === 'ES256' &&
    head.kid === KEY_ID &&
    isRecord(body) &&
    body.iss === TEAM_ID &&
    Number.isInteger(body.iat) &&
    verify(
      'sha256',
      Buffer.from(`${header}.${claims}`),
      { key, dsaEncoding: 'ieee-p1363' },
      Buffer.from(signature, 'base64url'),
    )
  );
}

const flatten = (headers: IncomingHttpHeaders): Record<string, string> =>
  Object.fromEntries(Object.entries(headers).map(([name, value]) => [name, String(value)]));

export class ApnsStub {
  readonly pushes: StubPush[] = [];
  /** The private key's PEM, for APNS_KEY. */
  readonly key: string;
  private readonly publicKey: KeyObject;
  private readonly queued = new Map<string, StubAnswer[]>();
  private readonly sessions = new Set<ServerHttp2Session>();
  private server: Http2Server | undefined;
  url = '';

  constructor() {
    const pair = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
    this.key = pair.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
    this.publicKey = pair.publicKey;
  }

  /** The next answers for a token, in order; 200 once they're used up. */
  answer(token: string, ...answers: StubAnswer[]): this {
    this.queued.set(token, [...(this.queued.get(token) ?? []), ...answers]);
    return this;
  }

  start(): Promise<void> {
    this.server = createServer();
    this.server.on('session', (session) => {
      this.sessions.add(session);
      session.on('close', () => {
        this.sessions.delete(session);
      });
    });
    this.server.on('stream', (stream, headers) => {
      const chunks: Buffer[] = [];
      stream.on('data', (chunk: Buffer) => {
        chunks.push(chunk);
      });
      stream.on('end', () => {
        const flat = flatten(headers);
        const token = (flat[constants.HTTP2_HEADER_PATH] ?? '').replace(/^\/3\/device\//u, '');
        this.pushes.push({
          token,
          headers: flat,
          body: bodyOf(Buffer.concat(chunks).toString('utf8')),
          signed: isSigned(flat.authorization, this.publicKey),
        });
        const answer = this.queued.get(token)?.shift() ?? { status: 200 };
        stream.respond({ [constants.HTTP2_HEADER_STATUS]: answer.status });
        stream.end(answer.reason === undefined ? '' : JSON.stringify({ reason: answer.reason }));
      });
    });
    return new Promise((resolve) => {
      this.server?.listen(0, '127.0.0.1', () => {
        const address = this.server?.address();
        const port = typeof address === 'object' && address !== null ? address.port : 0;
        this.url = `http://127.0.0.1:${String(port)}`;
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
      for (const session of this.sessions) {
        session.destroy();
      }
      this.server.close(() => {
        resolve();
      });
    });
  }

  reset(): void {
    this.pushes.length = 0;
    this.queued.clear();
  }

  /** The pushes to one token. */
  to(token: string): StubPush[] {
    return this.pushes.filter((push) => push.token === token);
  }

  /** The alerts to one token (not its silent refreshes). */
  alerts(token: string): StubPush[] {
    return this.to(token).filter((push) => push.headers['apns-push-type'] === 'alert');
  }

  /** The silent refreshes (apns-push-type background) to one token. */
  refreshes(token: string): StubPush[] {
    return this.to(token).filter((push) => push.headers['apns-push-type'] === 'background');
  }

  /** The Live Activity events (start, update, end) sent to one token, in order. */
  events(token: string): unknown[] {
    return this.to(token).map((push) => push.body.aps.event);
  }
}
