import { badInput } from '../errors.js';
import { CLIENT_KINDS, type ClientKind, prefixOf } from './events.js';

// What the phone reports it saw (reportClientEvents, AUDIT-CONTRACT.md),
// checked as push/input.ts checks a registration: bounded in count and size,
// known kinds only. One event that isn't right is turned away with why; the
// rest of its batch is kept.

/** The most events one batch may carry. */
export const MAX_BATCH = 100;
const MAX_TEXT = 100;
const MAX_DETAIL = 2000;
const OLDEST_MS = 7 * 24 * 60 * 60_000;
const AHEAD_MS = 10 * 60_000;

/** An event as the app sends it: a field it leaves out (undefined) is the same as null. */
export interface ClientEvent {
  id: string;
  kind: string;
  at: Date;
  flightId?: string | null;
  notificationId?: string | null;
  event?: string | null;
  observedAt?: Date | null;
  token?: string | null;
  state?: string | null;
  appVersion?: string | null;
  build?: string | null;
  detail?: string | null;
}

type Given = Required<{ [K in keyof ClientEvent]: Exclude<ClientEvent[K], undefined> }>;

const given = (event: ClientEvent): Given => ({
  id: event.id,
  kind: event.kind,
  at: event.at,
  flightId: event.flightId ?? null,
  notificationId: event.notificationId ?? null,
  event: event.event ?? null,
  observedAt: event.observedAt ?? null,
  token: event.token ?? null,
  state: event.state ?? null,
  appVersion: event.appVersion ?? null,
  build: event.build ?? null,
  detail: event.detail ?? null,
});

/** An event as it's recorded: its kind, when, its flight, and the rest as detail. */
export interface CheckedEvent {
  key: string;
  kind: ClientKind;
  at: Date;
  flightId: string | null;
  detail: Record<string, unknown>;
}

const ID = /^[A-Za-z0-9-]{1,64}$/u;
const FLIGHT = /^[A-Z0-9-]{1,64}$/u;
const TOKEN = /^[0-9a-fA-F]{8,512}$/u;
const isKind = (kind: string): kind is ClientKind => CLIENT_KINDS.some((each) => each === kind);

/** The free-text fields: each at most 100 characters, no control characters. */
function textProblem(event: Given): string | undefined {
  for (const [name, value] of Object.entries({
    notificationId: event.notificationId,
    event: event.event,
    state: event.state,
    appVersion: event.appVersion,
    build: event.build,
  })) {
    if (value !== null && (value.length > MAX_TEXT || /\p{Cc}/u.test(value))) {
      return `${name} is at most ${String(MAX_TEXT)} characters of text`;
    }
  }
  return undefined;
}

/** `detail` as an object, or why it isn't one. */
function detailOf(text: string | null): Record<string, unknown> | string {
  if (text === null) {
    return {};
  }
  if (text.length > MAX_DETAIL) {
    return `detail is at most ${String(MAX_DETAIL)} characters`;
  }
  try {
    const parsed: unknown = JSON.parse(text);
    if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
      return { ...parsed };
    }
  } catch {
    // Not JSON: said below.
  }
  return 'detail is a JSON object';
}

/** Why an event is turned away, or undefined when it's fine. */
function problemOf(event: Given, now: Date): string | undefined {
  if (!ID.test(event.id)) {
    return 'id is letters, digits and dashes (a UUID), at most 64';
  }
  if (!isKind(event.kind)) {
    return `kind is one of ${CLIENT_KINDS.join(', ')}`;
  }
  const age = now.getTime() - event.at.getTime();
  if (Number.isNaN(age) || age > OLDEST_MS || age < -AHEAD_MS) {
    return 'at is within the last 7 days (and not ahead of the server by 10 minutes)';
  }
  if (event.flightId !== null && !FLIGHT.test(event.flightId)) {
    return 'flightId is a flight’s id, as the API gives it';
  }
  if (event.token !== null && !TOKEN.test(event.token)) {
    return 'token is hex, as the phone gives it';
  }
  if (event.observedAt !== null && Number.isNaN(event.observedAt.getTime())) {
    return 'observedAt is an instant';
  }
  return textProblem(event);
}

/** One event checked: what's recorded, or why not. */
export function checkClientEvent(sent: ClientEvent, now: Date): CheckedEvent | string {
  const event = given(sent);
  const problem = problemOf(event, now);
  if (problem !== undefined) {
    return problem;
  }
  const extra = detailOf(event.detail);
  if (typeof extra === 'string' || !isKind(event.kind)) {
    return typeof extra === 'string' ? extra : 'kind is unknown';
  }
  return {
    key: event.id,
    kind: event.kind,
    at: event.at,
    flightId: event.flightId,
    detail: {
      clientId: event.id,
      notificationId: event.notificationId,
      event: event.event,
      // In whole seconds since 1970, as the content state the push carried
      // has it (push/activity.ts), so the trail's check can match the two.
      observedAt: event.observedAt === null ? null : Math.round(event.observedAt.getTime() / 1000),
      token: prefixOf(event.token),
      state: event.state,
      appVersion: event.appVersion,
      build: event.build,
      extra,
      receivedAt: now,
    },
  };
}

/** A batch's size, checked before anything in it is: BAD_INPUT past MAX_BATCH. */
export function checkBatch(events: readonly unknown[]): void {
  if (events.length > MAX_BATCH) {
    throw badInput(
      `At most ${String(MAX_BATCH)} events go in one batch; send the rest in another.`,
    );
  }
}
