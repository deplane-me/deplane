import { createPrivateKey, type KeyObject, randomUUID, sign } from 'node:crypto';
import { type ClientHttp2Session, connect, constants } from 'node:http2';

// Apple's push service over HTTP/2 with a provider token (a JWT signed with
// the team's .p8 key, ES256), on Node's own http2 and crypto. One session
// per host, kept open and reused; the token is reused for 50 minutes (APNs
// takes one up to an hour old, and refuses a new one more often than every
// 20). docs/DESIGN.md, "Pushes". Used by the backend's direct mode
// (PUSH=apns) and by the push relay (relay/).

export type ApnsEnvironmentName = 'development' | 'production';

export type ApnsPushType = 'alert' | 'liveactivity' | 'background';

/** An outbox row's apns-push-type, as stored: alert unless it's one of the others. */
export const pushTypeOf = (stored: string): ApnsPushType =>
  stored === 'liveactivity' || stored === 'background' ? stored : 'alert';

/**
 * A payload with this server's id beside `aps` as `server` (outside a Live
 * Activity's content-state, which keeps its shape): the app drops a push
 * from a server it isn't connected to. A payload that isn't an object goes
 * as it is.
 */
export function withServer(payload: unknown, server: string): unknown {
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
    return payload;
  }
  return { ...payload, server };
}

export interface ApnsSettings {
  /** The .p8's text (PEM). Never logged. */
  key: string;
  keyId: string;
  teamId: string;
  /** The app's bundle id: alerts go to it, Live Activities to it plus .push-type.liveactivity. */
  topic: string;
  /** Instead of Apple's hosts, for both environments: the tests' local stub. */
  host?: string | undefined;
  /**
   * Refuse Apple's own hosts (every send answers no, without trying): the
   * caller sets it under tests and CI, so no test ever reaches Apple.
   */
  refuseApple?: boolean | undefined;
}

export interface ApnsRequest {
  token: string;
  environment: ApnsEnvironmentName;
  /** background: a silent refresh (content-available, priority 5). */
  pushType: ApnsPushType;
  topic: string;
  priority: number;
  collapseId?: string | null;
  payload: unknown;
  /** The apns-id to send it with (a UUID; APNs makes one up without it): the audit trail keeps it. */
  apnsId?: string;
}

export type ApnsOutcome =
  | { ok: true; status: number }
  | {
      ok: false;
      /** null: no answer (the connection failed or timed out). */
      status: number | null;
      reason: string;
      /** The token is no good any more: drop it. */
      gone: boolean;
      /** Worth trying again later. */
      retry: boolean;
    };

const HOSTS: Record<ApnsEnvironmentName, string> = {
  development: 'https://api.sandbox.push.apple.com',
  production: 'https://api.push.apple.com',
};

/** Whether a URL is Apple's push service (a stub on this machine isn't). */
export const isApple = (url: string): boolean => {
  const host = URL.canParse(url) ? new URL(url).hostname.toLowerCase() : '';
  return host === 'push.apple.com' || host.endsWith('.push.apple.com');
};

const TOKEN_REUSE_MS = 50 * 60_000;
const TIMEOUT_MS = 10_000;

// The reasons APNs gives for a token that's gone (410 is always one).
const GONE = new Set(['BadDeviceToken', 'Unregistered', 'ExpiredToken']);
// Ours to fix by signing a new provider token.
const STALE_PROVIDER_TOKEN = new Set(['ExpiredProviderToken', 'InvalidProviderToken']);

/** A token as logs show it: its first 8 characters. */
export const shortToken = (token: string): string => `${token.slice(0, 8)}…`;

const base64url = (value: Buffer | string): string => Buffer.from(value).toString('base64url');

/** The .p8 key, as given in the environment (a Secret's value may have its newlines escaped). */
export const parseKey = (pem: string): KeyObject =>
  createPrivateKey(pem.includes('\\n') ? pem.replaceAll('\\n', '\n') : pem);

/** Why APNs said no: its body's `reason` (BadDeviceToken…), else the status. */
function reasonOf(status: number | null, body: string): string {
  try {
    const parsed: unknown = JSON.parse(body);
    if (typeof parsed === 'object' && parsed !== null && 'reason' in parsed) {
      return String(parsed.reason);
    }
  } catch {
    // Empty, or not JSON: the status says enough.
  }
  return status === 200 ? '' : `HTTP ${String(status)}`;
}

export class ApnsClient {
  private readonly key: KeyObject;
  private readonly sessions = new Map<string, ClientHttp2Session>();
  private jwt: { value: string; at: number } | undefined;

  constructor(
    private readonly settings: ApnsSettings,
    private readonly now: () => Date = () => new Date(),
  ) {
    this.key = parseKey(settings.key);
  }

  get topic(): string {
    return this.settings.topic;
  }

  /** The provider token: signed afresh every 50 minutes, or when APNs says it's stale. */
  private providerToken(): string {
    const at = this.now().getTime();
    if (this.jwt !== undefined && at - this.jwt.at < TOKEN_REUSE_MS && at >= this.jwt.at) {
      return this.jwt.value;
    }
    const header = base64url(JSON.stringify({ alg: 'ES256', kid: this.settings.keyId }));
    const claims = base64url(
      JSON.stringify({ iss: this.settings.teamId, iat: Math.floor(at / 1000) }),
    );
    const signature = sign('sha256', Buffer.from(`${header}.${claims}`), {
      key: this.key,
      dsaEncoding: 'ieee-p1363',
    });
    this.jwt = { value: `${header}.${claims}.${base64url(signature)}`, at };
    return this.jwt.value;
  }

  private hostFor(environment: ApnsEnvironmentName): string {
    const host = this.settings.host ?? HOSTS[environment];
    if (this.settings.refuseApple === true && isApple(host)) {
      // Like FlightAware's guard: no test ever reaches Apple.
      throw new Error('APNs is refused under tests and CI: point APNS_HOST at a stub.');
    }
    return host;
  }

  private session(host: string): ClientHttp2Session {
    const open = this.sessions.get(host);
    if (open !== undefined && !open.closed && !open.destroyed) {
      return open;
    }
    const session = connect(host);
    session.unref();
    const forget = () => {
      if (this.sessions.get(host) === session) {
        this.sessions.delete(host);
      }
    };
    session.on('error', forget);
    session.on('close', forget);
    session.on('goaway', forget);
    this.sessions.set(host, session);
    return session;
  }

  /** Sends one push and says how it went. Never throws for APNs' own answers. */
  async send(push: ApnsRequest): Promise<ApnsOutcome> {
    let host: string;
    try {
      host = this.hostFor(push.environment);
    } catch (error) {
      return { ok: false, status: null, reason: String(error), gone: false, retry: false };
    }
    const headers: Record<string, string> = {
      [constants.HTTP2_HEADER_METHOD]: 'POST',
      [constants.HTTP2_HEADER_PATH]: `/3/device/${push.token}`,
      authorization: `bearer ${this.providerToken()}`,
      'apns-push-type': push.pushType,
      'apns-topic': push.topic,
      'apns-priority': String(push.priority),
      'apns-id': push.apnsId ?? randomUUID(),
      'content-type': 'application/json',
    };
    if (push.collapseId !== undefined && push.collapseId !== null) {
      headers['apns-collapse-id'] = push.collapseId.slice(0, 64);
    }
    const answer = await this.request(host, headers, JSON.stringify(push.payload));
    if (answer.status === 200) {
      return { ok: true, status: 200 };
    }
    const reason = answer.reason;
    if (STALE_PROVIDER_TOKEN.has(reason)) {
      this.jwt = undefined;
    }
    const gone = answer.status === 410 || GONE.has(reason);
    const retry =
      !gone &&
      (answer.status === null ||
        answer.status === 429 ||
        answer.status >= 500 ||
        STALE_PROVIDER_TOKEN.has(reason));
    return { ok: false, status: answer.status, reason, gone, retry };
  }

  private request(
    host: string,
    headers: Record<string, string>,
    body: string,
  ): Promise<{ status: number | null; reason: string }> {
    return new Promise((resolve) => {
      let settled = false;
      const done = (status: number | null, reason: string) => {
        if (!settled) {
          settled = true;
          resolve({ status, reason });
        }
      };
      let stream;
      try {
        stream = this.session(host).request(headers);
      } catch (error) {
        done(null, `Couldn't reach APNs: ${String(error)}`);
        return;
      }
      stream.setTimeout(TIMEOUT_MS, () => {
        stream.close(constants.NGHTTP2_CANCEL);
        done(null, 'APNs took too long to answer');
      });
      let status: number | null = null;
      const chunks: Buffer[] = [];
      stream.on('response', (responseHeaders) => {
        status = Number(responseHeaders[constants.HTTP2_HEADER_STATUS]);
      });
      stream.on('data', (chunk: Buffer) => {
        chunks.push(chunk);
      });
      stream.on('end', () => {
        done(status, reasonOf(status, Buffer.concat(chunks).toString('utf8')));
      });
      stream.on('error', (error: Error) => {
        done(null, `Couldn't reach APNs: ${error.message}`);
      });
      stream.end(body);
    });
  }

  close(): void {
    for (const session of this.sessions.values()) {
      session.close();
    }
    this.sessions.clear();
  }
}
