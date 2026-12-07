import { HANDLE_PREFIX, SERVER_KEY } from '@deplane/apns';

// What the relay takes, checked field by field before anything is sent: a
// push (POST /v1/push: an alert, a Live Activity update or a silent
// background refresh), a test (POST /v1/test), or a request for a handle
// (POST /v1/handles). A push or a test names its phone by a handle (the app's
// sealed stand-in for its token, handles.ts) or, only with ALLOW_RAW_TOKENS,
// by the raw token. Anything else, or anything more, is refused: 400
// BadRequest, a topic this relay doesn't serve 403 TopicNotServed, a payload
// over APNs' limit 413 PayloadTooLarge. None of them is worth trying again.

type Environment = 'production' | 'development';
/** background: a silent refresh (content-available), to the bare topic at priority 5. */
type PushType = 'alert' | 'liveactivity' | 'background';

/** Who a push or test goes to: a raw token and its environment, or a handle (which holds both). */
export type Target =
  | { kind: 'token'; token: string; environment: Environment }
  | { kind: 'handle'; handle: string; environment: Environment | undefined };

/** A push, as APNs is sent it: the target resolved to a token. */
export interface Push {
  token: string;
  environment: Environment;
  pushType: PushType;
  topic: string;
  priority: 5 | 10;
  collapseId?: string;
  payload: Record<string, unknown>;
  /** The apns-id to send it with: the sender's own, so its records match the phone's. */
  apnsId?: string;
}

/** A POST /v1/push body, checked: the push with its target still to resolve. */
export type PushRequest = Omit<Push, 'token' | 'environment'> & { target: Target };

/** A POST /v1/handles body, checked. */
export interface HandleRequest {
  token: string;
  environment: Environment;
  /** The app's bundle id; the relay's first topic when left out. */
  bundleId: string;
  /** The server it's for: its public key, base64url. */
  server: string;
}

export interface Refusal {
  status: 400 | 403 | 413;
  reason: 'BadRequest' | 'TopicNotServed' | 'PayloadTooLarge';
  /** What was wrong, in words (400s only). */
  detail?: string;
}

/** The most a request's body may be: a Live Activity's 5 KB payload and the fields around it. */
export const MAX_BODY_BYTES = 6 * 1024;

/** APNs' own limits on a payload, by push type. */
const PAYLOAD_LIMITS: Record<PushType, number> = {
  alert: 4096,
  liveactivity: 5120,
  background: 4096,
};

const LIVE_ACTIVITY_SUFFIX = '.push-type.liveactivity';
const TOKEN = /^(?:[0-9A-Fa-f]{2}){32,100}$/u;
const HANDLE = /^dh1\.[A-Za-z0-9_-]{80,600}$/u;
const UUID = /^[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}$/u;
const PUSH_FIELDS = new Set([
  'token',
  'handle',
  'environment',
  'pushType',
  'topic',
  'priority',
  'collapseId',
  'payload',
  'apnsId',
]);
const TEST_FIELDS = new Set(['token', 'handle', 'environment']);
const HANDLE_FIELDS = new Set(['token', 'environment', 'topic', 'server']);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const bad = (detail: string): Refusal => ({ status: 400, reason: 'BadRequest', detail });

export const isRefusal = (value: unknown): value is Refusal =>
  isRecord(value) && 'reason' in value && 'status' in value;

/** The body as an object of known keys only. */
function fieldsOf(body: unknown, known: ReadonlySet<string>): Record<string, unknown> | Refusal {
  if (!isRecord(body)) {
    return bad('The body must be a JSON object');
  }
  const unknown = Object.keys(body).filter((key) => !known.has(key));
  return unknown.length > 0 ? bad(`Unknown field ${unknown.join(', ')}`) : body;
}

function environmentOf(value: unknown): Environment | Refusal {
  return value === 'production' || value === 'development'
    ? value
    : bad('environment must be production or development');
}

/** A raw token: 64 to 200 hex characters (32 to 100 bytes). */
function tokenOf(value: unknown): string | Refusal {
  return typeof value === 'string' && TOKEN.test(value)
    ? value.toLowerCase()
    : bad('token must be a device token: 64 to 200 hex characters');
}

/** Exactly one of `handle` and `token`: a handle's environment is optional, a token's required. */
function targetOf(fields: Record<string, unknown>): Target | Refusal {
  const { handle, token } = fields;
  if (handle !== undefined && token !== undefined) {
    return bad('Send a handle or a token, not both');
  }
  if (handle !== undefined) {
    if (typeof handle !== 'string' || !HANDLE.test(handle) || !handle.startsWith(HANDLE_PREFIX)) {
      return bad('handle must be a handle from POST /v1/handles');
    }
    if (fields.environment === undefined) {
      return { kind: 'handle', handle, environment: undefined };
    }
    const environment = environmentOf(fields.environment);
    return isRefusal(environment) ? environment : { kind: 'handle', handle, environment };
  }
  const raw = tokenOf(token);
  if (isRefusal(raw)) {
    return token === undefined ? bad('Send a handle (or a token)') : raw;
  }
  const environment = environmentOf(fields.environment);
  return isRefusal(environment) ? environment : { kind: 'token', token: raw, environment };
}

/**
 * Whether `topic` is one this relay serves, for this push type: alerts and
 * background pushes go to the bundle id, Live Activities to its
 * `.push-type.liveactivity` topic.
 */
function serves(topics: readonly string[], topic: string, pushType: PushType): boolean {
  return topics.some((each) => topic === topicFor(each, pushType));
}

/** The APNs topic a push type goes to, for a bundle id. */
export const topicFor = (bundleId: string, pushType: PushType): string =>
  pushType === 'liveactivity' ? `${bundleId}${LIVE_ACTIVITY_SUFFIX}` : bundleId;

/** A POST /v1/push body, checked; or why it's refused. */
export function pushFrom(body: unknown, topics: readonly string[]): PushRequest | Refusal {
  const fields = fieldsOf(body, PUSH_FIELDS);
  if (isRefusal(fields)) {
    return fields;
  }
  const target = targetOf(fields);
  return isRefusal(target) ? target : pushFieldsOf(fields, target, topics);
}

/** A push's fields but its target, checked. */
function pushFieldsOf(
  fields: Record<string, unknown>,
  target: Target,
  topics: readonly string[],
): PushRequest | Refusal {
  const { pushType, topic, priority, collapseId, payload, apnsId } = fields;
  if (pushType !== 'alert' && pushType !== 'liveactivity' && pushType !== 'background') {
    return bad('pushType must be alert, liveactivity or background');
  }
  if (typeof topic !== 'string') {
    return bad('topic must be a string');
  }
  if (priority !== 5 && priority !== 10) {
    return bad('priority must be 5 or 10');
  }
  // Apple refuses a background push at priority 10.
  if (pushType === 'background' && priority !== 5) {
    return bad('priority must be 5 for a background push');
  }
  if (
    collapseId !== undefined &&
    collapseId !== null &&
    (typeof collapseId !== 'string' || collapseId === '' || Buffer.byteLength(collapseId) > 64)
  ) {
    return bad('collapseId must be a string of at most 64 bytes');
  }
  if (!isRecord(payload) || !isRecord(payload.aps)) {
    return bad('payload must be an object with an aps dictionary');
  }
  if (apnsId !== undefined && (typeof apnsId !== 'string' || !UUID.test(apnsId))) {
    return bad('apnsId must be a UUID');
  }
  if (!serves(topics, topic, pushType)) {
    return { status: 403, reason: 'TopicNotServed' };
  }
  if (Buffer.byteLength(JSON.stringify(payload)) > PAYLOAD_LIMITS[pushType]) {
    return { status: 413, reason: 'PayloadTooLarge' };
  }
  return {
    target,
    pushType,
    topic,
    priority,
    ...(typeof collapseId === 'string' ? { collapseId } : {}),
    payload,
    ...(apnsId === undefined ? {} : { apnsId }),
  };
}

/** A POST /v1/test body, checked: its target; or why it's refused. */
export function testFrom(body: unknown): Target | Refusal {
  const fields = fieldsOf(body, TEST_FIELDS);
  return isRefusal(fields) ? fields : targetOf(fields);
}

/** A POST /v1/handles body, checked; or why it's refused. */
export function handleRequestFrom(
  body: unknown,
  topics: readonly string[],
): HandleRequest | Refusal {
  const fields = fieldsOf(body, HANDLE_FIELDS);
  if (isRefusal(fields)) {
    return fields;
  }
  const token = tokenOf(fields.token);
  if (isRefusal(token)) {
    return token;
  }
  const environment = environmentOf(fields.environment);
  if (isRefusal(environment)) {
    return environment;
  }
  if (typeof fields.server !== 'string' || !SERVER_KEY.test(fields.server)) {
    return bad(
      'server must be the server’s key: 43 base64url characters (pushRegistration.serverKey)',
    );
  }
  const bundleId = fields.topic ?? topics[0];
  if (typeof bundleId !== 'string') {
    return bad('topic must be the app’s bundle id');
  }
  if (!topics.includes(bundleId)) {
    return { status: 403, reason: 'TopicNotServed' };
  }
  return { token, environment, bundleId, server: fields.server };
}
