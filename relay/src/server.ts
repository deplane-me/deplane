import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';

import { type ApnsOutcome, type ApnsRequest, shortToken } from '@deplane/apns';

import {
  type Answer,
  fromRefusal,
  NOT_FOUND,
  NOT_JSON,
  RATE_LIMITED,
  refused,
  withDetail,
} from './answers.js';
import type { RelayConfig } from './config.js';
import { seal } from './handles.js';
import { bodyOf, clientOf, jsonOf, reply } from './http.js';
import { RateLimiter } from './rate-limit.js';
import {
  handleRequestFrom,
  isRefusal,
  MAX_BODY_BYTES,
  type Push,
  pushFrom,
  type Target,
  testFrom,
  topicFor,
} from './requests.js';
import { SeenSignatures, type Signed, signerOf } from './server-auth.js';
import { type Resolved, resolveTarget } from './targets.js';

// The relay's HTTP API, the whole of it (relay/README.md):
//
//   GET  /health      {ok, topics, version, rawTokens}
//   POST /v1/handles  a handle for a device token, for one server (the app asks)
//   POST /v1/push     one push to a handle, sent to APNs as given; APNs' answer back
//   POST /v1/test     a fixed alert to a handle; APNs' answer back
//
// Anything else is a 404. No accounts and nothing stored: a server is the
// key it signs with (server-auth.ts), and a handle (handles.ts) says which
// server may push to it. So what it takes is narrow: only its own topics,
// well-formed pushes of APNs' sizes, at rates a household's server needs,
// from any one address and server, and to any one token. No payload or
// whole token is logged.

/** What sends to APNs: an ApnsClient, in the tests one pointed at the stub. */
interface Sender {
  send(push: ApnsRequest): Promise<ApnsOutcome>;
}

type Log = (line: Record<string, unknown>) => void;

export interface RelayOptions {
  config: RelayConfig;
  sender: Sender;
  /** The clock, in ms: the rate limits', signatures' and handles'. */
  now?: () => number;
  /** Where its log lines go: one JSON object a line. */
  log?: Log;
}

/** /v1/test's alert: fixed, so the relay can't be made to say anything. */
export const TEST_ALERT = {
  aps: {
    alert: {
      title: 'Deplane push relay test',
      body: 'Pushes through this relay reach this iPhone.',
    },
    sound: 'default',
  },
};

const stdout: Log = (line) => {
  process.stdout.write(`${JSON.stringify({ at: new Date().toISOString(), ...line })}\n`);
};

type Path = '/v1/push' | '/v1/test' | '/v1/handles';
const isPath = (path: string): path is Path =>
  path === '/v1/push' || path === '/v1/test' || path === '/v1/handles';

/** The API's routes over one config, sender and set of rate limits. */
class Relay {
  private readonly perIp: RateLimiter;
  private readonly perToken: RateLimiter;
  private readonly testPerToken: RateLimiter;
  private readonly perServer: RateLimiter;
  private readonly handlesPerToken: RateLimiter;
  private readonly seen = new SeenSignatures();

  constructor(
    private readonly config: RelayConfig,
    private readonly sender: Sender,
    readonly log: Log,
    private readonly now: () => number,
  ) {
    this.perIp = new RateLimiter(config.limits.perIp, now);
    this.perToken = new RateLimiter(config.limits.perToken, now);
    this.testPerToken = new RateLimiter(config.limits.testPerToken, now);
    this.perServer = new RateLimiter(config.limits.perServer, now);
    this.handlesPerToken = new RateLimiter(config.limits.handlesPerToken, now);
  }

  async handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const path = new URL(request.url ?? '/', 'http://relay').pathname;
    if (request.method === 'GET' && path === '/health') {
      const { topics, version, allowRawTokens } = this.config;
      reply(response, { ok: true, topics, version, rawTokens: allowRawTokens }, 200);
      return;
    }
    if (request.method !== 'POST' || !isPath(path)) {
      reply(response, NOT_FOUND, 404);
      return;
    }
    const answer = await this.post(request, path);
    // No answer from Apple is the relay's 502; anything else, Apple's status or its own.
    reply(response, answer, answer.status ?? 502);
  }

  /** A POST's body, once its address is under its limit: JSON, at most 6 KB, and who signed it. */
  private async bodyOf(
    request: IncomingMessage,
    path: Path,
  ): Promise<{ json: unknown; signed: Signed } | { refused: Answer }> {
    if (!this.perIp.take(clientOf(request, this.config))) {
      return { refused: RATE_LIMITED };
    }
    if (!/^application\/json\s*(?:;|$)/iu.test(request.headers['content-type'] ?? '')) {
      return { refused: NOT_JSON };
    }
    const body = await bodyOf(request, MAX_BODY_BYTES);
    if (body === 'too large') {
      return { refused: refused(413, 'PayloadTooLarge') };
    }
    const signed = signerOf(
      { method: 'POST', path, headers: request.headers, body },
      this.now(),
      this.seen,
    );
    if (signed.kind === 'refused') {
      return { refused: withDetail(refused(401, 'BadSignature'), signed.detail) };
    }
    if (signed.kind === 'signed' && !this.perServer.take(signed.server)) {
      return { refused: RATE_LIMITED };
    }
    return { json: jsonOf(body), signed };
  }

  private async post(request: IncomingMessage, path: Path): Promise<Answer> {
    const body = await this.bodyOf(request, path);
    if ('refused' in body) {
      return body.refused;
    }
    if (path === '/v1/handles') {
      return this.issue(body.json);
    }
    return path === '/v1/test'
      ? this.test(body.json, body.signed)
      : this.push(body.json, body.signed);
  }

  /** A push's or test's target as a token (targets.ts), or why not. */
  private resolve(target: Target, signed: Signed) {
    const { allowRawTokens, handleKeys } = this.config;
    return resolveTarget(target, signed, { allowRawTokens, handleKeys, nowMs: this.now() });
  }

  private push(json: unknown, signed: Signed): Promise<Answer> | Answer {
    const push = pushFrom(json, this.config.topics);
    if (isRefusal(push)) {
      return fromRefusal(push);
    }
    const to = this.resolve(push.target, signed);
    if ('ok' in to) {
      return to;
    }
    // A handle is for one app: its pushes go to that app's topics only.
    if (to.handle !== null && push.topic !== topicFor(to.handle.bundleId, push.pushType)) {
      return fromRefusal({ status: 403, reason: 'TopicNotServed' });
    }
    const { target: _target, ...rest } = push;
    return this.perToken.take(to.token)
      ? this.send('push', { ...rest, token: to.token, environment: to.environment }, to, signed)
      : RATE_LIMITED;
  }

  private test(json: unknown, signed: Signed): Promise<Answer> | Answer {
    const target = testFrom(json);
    if (isRefusal(target)) {
      return fromRefusal(target);
    }
    const to = this.resolve(target, signed);
    if ('ok' in to) {
      return to;
    }
    if (!this.testPerToken.take(to.token)) {
      return RATE_LIMITED;
    }
    const topic = to.handle?.bundleId ?? this.config.topics[0] ?? '';
    const { token, environment } = to;
    const test: Push = {
      token,
      environment,
      pushType: 'alert',
      topic,
      priority: 10,
      payload: TEST_ALERT,
    };
    return this.send('test', test, to, signed);
  }

  /** POST /v1/handles: a handle sealing the token for one server, good for RELAY_HANDLE_TTL_DAYS. */
  private issue(json: unknown): Answer {
    const asked = handleRequestFrom(json, this.config.topics);
    if (isRefusal(asked)) {
      return fromRefusal(asked);
    }
    if (!this.handlesPerToken.take(asked.token)) {
      return RATE_LIMITED;
    }
    const key = this.config.handleKeys[0];
    if (key === undefined) {
      return refused(503, 'HandlesOff');
    }
    const expiresAt = Math.floor(this.now() / 1000) + this.config.handleTtlDays * 86_400;
    const { handle, id } = seal({ ...asked, expiresAt }, key);
    this.log({
      msg: 'handle',
      token: shortToken(asked.token),
      server: asked.server.slice(0, 8),
      handle: id,
      topic: asked.bundleId,
      environment: asked.environment,
    });
    return { ok: true, status: 200, handle, expiresAt: new Date(expiresAt * 1000).toISOString() };
  }

  /** One push to APNs, logged without its payload or whole token, and APNs' answer as the relay's. */
  private async send(
    kind: 'push' | 'test',
    push: Push,
    to: Resolved,
    signed: Signed,
  ): Promise<Answer> {
    const apnsId = push.apnsId ?? globalThis.crypto.randomUUID();
    const started = performance.now();
    const outcome = await this.sender.send({ ...push, apnsId });
    this.log({
      msg: kind,
      token: shortToken(push.token),
      handle: to.handle?.id ?? null,
      server: signed.kind === 'signed' ? signed.server.slice(0, 8) : null,
      topic: push.topic,
      pushType: push.pushType,
      environment: push.environment,
      status: outcome.status,
      reason: outcome.ok ? null : outcome.reason,
      ms: Math.round(performance.now() - started),
    });
    return outcome.ok ? { ok: true, status: 200, apnsId } : outcome;
  }
}

/** The relay as a node:http server, not yet listening. */
export function createRelay(options: RelayOptions): Server {
  const relay = new Relay(
    options.config,
    options.sender,
    options.log ?? stdout,
    options.now ?? Date.now,
  );
  const server = createServer((request, response) => {
    relay.handle(request, response).catch((error: unknown) => {
      relay.log({ msg: 'error', error: error instanceof Error ? error.message : String(error) });
      if (!response.headersSent) {
        reply(response, refused(500, 'InternalError', true), 500);
      }
    });
  });
  // A slow client can't hold a connection open: the whole request in 15 s.
  server.requestTimeout = 15_000;
  server.headersTimeout = 10_000;
  return server;
}
