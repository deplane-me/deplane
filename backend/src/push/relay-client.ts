import { type ApnsOutcome, type ApnsRequest, isHandle } from '@deplane/apns';
import { z } from 'zod';

import { relayBase } from './mode.js';

// PUSH=relay: each push POSTed to a push relay (relay/README.md), which
// signs it with the app's team key and sends it to Apple, answering what
// Apple said in ApnsOutcome's shape, so the outbox's retries and drops work
// as they do with a key of our own. Nothing but the push goes to it: the
// handle the app gave (or, from an app before handles, the token and its
// environment), type, topic, priority and collapse id, the payload. Each
// request is signed with this server's key (identity.service.ts), which is
// how the relay knows a handle is this server's to use.

const PUSH_TIMEOUT_MS = 15_000;
const HEALTH_TIMEOUT_MS = 5_000;

const Answer = z.union([
  z.object({ ok: z.literal(true), status: z.number().int() }),
  z.object({
    ok: z.literal(false),
    status: z.number().int().nullable(),
    reason: z.string(),
    gone: z.boolean(),
    retry: z.boolean(),
  }),
]);

const Health = z.object({
  ok: z.literal(true),
  topics: z.array(z.string()),
  version: z.string().nullish(),
  rawTokens: z.boolean().nullish(),
});

/** A relay's /health, as pushSettings shows it. */
export interface RelayHealth {
  reachable: boolean;
  /** It serves this server's APNS_TOPIC. */
  servesTopic: boolean;
  topics: string[];
  version: string | null;
  /** It takes raw device tokens as well as handles (ALLOW_RAW_TOKENS); null from a relay before handles, which takes only tokens. */
  rawTokens: boolean | null;
  /** Why it isn't reachable. */
  error: string | null;
}

const jsonOf = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};

/** Why a fetch failed, in words: its cause's (ECONNREFUSED …) when it has one. */
function failureOf(error: unknown): string {
  if (error instanceof Error) {
    return error.cause instanceof Error ? error.cause.message : error.message;
  }
  return String(error);
}

const down = (error: string): RelayHealth => ({
  reachable: false,
  servesTopic: false,
  topics: [],
  version: null,
  rawTokens: null,
  error,
});

/** Signs a request to the relay as this server (identity.service.ts): its headers. */
export type RelaySigner = (request: {
  method: string;
  path: string;
  body: string;
}) => Promise<Record<string, string>>;

/**
 * Who the push goes to: a handle as it is (it holds its own environment), or
 * a raw token and its environment (only a relay with ALLOW_RAW_TOKENS takes
 * those now).
 */
const targetOf = (push: ApnsRequest): Record<string, string> =>
  isHandle(push.token)
    ? { handle: push.token }
    : { token: push.token, environment: push.environment };

export class RelayClient {
  private readonly base: string;

  /**
   * `refused`: why this relay is never to be reached (Deplane's own, the
   * default, under tests and CI, where it would reach Apple): each push and
   * health check answers that instead, with nothing sent.
   */
  constructor(
    url: string,
    private readonly sign: RelaySigner = () => Promise.resolve({}),
    private readonly refused?: string,
  ) {
    this.base = relayBase(url);
  }

  /** One push through the relay, signed as this server. Never throws: no answer is `status: null`, to try again. */
  async send(push: ApnsRequest & { apnsId: string }): Promise<ApnsOutcome> {
    if (this.refused !== undefined) {
      return { ok: false, status: null, reason: this.refused, gone: false, retry: false };
    }
    const body = {
      ...targetOf(push),
      pushType: push.pushType,
      topic: push.topic,
      priority: push.priority,
      ...(push.collapseId === undefined || push.collapseId === null
        ? {}
        : { collapseId: push.collapseId.slice(0, 64) }),
      payload: push.payload,
      apnsId: push.apnsId,
    };
    let status: number;
    let text: string;
    try {
      const json = JSON.stringify(body);
      const signature = await this.sign({ method: 'POST', path: '/v1/push', body: json });
      const response = await fetch(`${this.base}/v1/push`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...signature },
        body: json,
        signal: AbortSignal.timeout(PUSH_TIMEOUT_MS),
      });
      status = response.status;
      text = await response.text();
    } catch (error) {
      return {
        ok: false,
        status: null,
        reason: `Couldn't reach the push relay: ${failureOf(error)}`,
        gone: false,
        retry: true,
      };
    }
    const answer = Answer.safeParse(jsonOf(text));
    if (answer.success) {
      return answer.data.ok ? { ok: true, status: answer.data.status } : answer.data;
    }
    // Not the relay's own answer (a proxy's error page, say): its status says what to do.
    return {
      ok: false,
      status,
      reason: `The push relay answered HTTP ${String(status)}`,
      gone: false,
      retry: status === 429 || status >= 500,
    };
  }

  /** The relay's /health now: reachable, and whether it serves `topic`. */
  async health(topic: string): Promise<RelayHealth> {
    if (this.refused !== undefined) {
      return down(this.refused);
    }
    try {
      const response = await fetch(`${this.base}/health`, {
        signal: AbortSignal.timeout(HEALTH_TIMEOUT_MS),
      });
      const health = Health.safeParse(jsonOf(await response.text()));
      if (!response.ok) {
        return down(`It answered HTTP ${String(response.status)}`);
      }
      if (!health.success) {
        return down('It answered, but not as a push relay does');
      }
      return {
        reachable: true,
        servesTopic: health.data.topics.includes(topic),
        topics: health.data.topics,
        version: health.data.version ?? null,
        rawTokens: health.data.rawTokens ?? null,
        error: null,
      };
    } catch (error) {
      return down(failureOf(error));
    }
  }
}
