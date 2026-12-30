// What the trail records, by kind (audit_events.kind), and the small helpers
// every writer uses: tokens cut to 8 characters, details bounded in size.
// docs/DESIGN.md, "The audit trail", lists the kinds; the runbook for reading
// them is the audit script's (scripts/audit.ts).

const KINDS = [
  /** A claimed poll begins: when it was due, the rule that set that time, how late. */
  'poll.started',
  /** It ended: ok, not found, refused (budget, rate limit) or failed, and its calls' cost. */
  'poll.finished',
  /** A claimed leg had nothing stored to poll. */
  'poll.skipped',
  /**
   * Whether a saved leg gets its one look for the terminals its number
   * usually uses (flights/usual-terminal.service.ts), and why or why not.
   */
  'usual.decided',
  /** That look's result: the usual terminals found (or none), from how many legs, and its cost. */
  'usual.looked',
  /** The next poll chosen, the rule that chose it, and the inputs it was worked out from. */
  'poll.planned',
  /** One provider call, as the ledger settled it, with the answer's body for a tracked flight. */
  'provider.call',
  /** A call the budget or the rate limit refused before it went out. */
  'provider.refused',
  /** An observation written: the state before and after, the diff, what was reported. */
  'ingest',
  /** A push written to the outbox: its payload as it will be sent, and why. */
  'push.queued',
  /** A push decided against, and why. */
  'push.skipped',
  /** One try at sending an outbox row to APNs: status, reason, apns-id, what became of it. */
  'apns.attempt',
  /** A token APNs said is gone, cleared. */
  'token.dropped',
  'device.registered',
  'device.removed',
  /** Another key of the same user took a device over (the phone paired again), and the old key if it was retired. */
  'device.taken_over',
  /** setDeviceNotify turned the device's `notify` off (this server sends it nothing) or on again. */
  'device.notify',
  /** The backend started one (push-to-start) or the app reported one's update token. */
  'activity.started',
  'activity.registered',
  /** Ended: by the phone, at the gate, cancelled, the flight taken off, or its token gone. */
  'activity.ended',
  /** Saved by a user (each user's own save: docs/DESIGN.md, "Users"). */
  'flight.saved',
  /** Taken off by its last user: polling stops, its Live Activities end. */
  'flight.removed',
  /** Taken off by one user while others still have it: still polled; that user's Live Activities end. */
  'flight.unsaved',
  /** testNotification's one alert. */
  'push.test',
  /** A pairing code made (by the page or app, the CLI, or the first start): never the code. */
  'pairing.created',
  /** A code traded for a phone's key: the key's id, never the key. */
  'pairing.redeemed',
  /** A redeem refused, and why (unknown, expired, used, malformed, rate limited); the phone only hears INVALID_CODE. */
  'pairing.refused',
  /** A paired phone's key revoked. */
  'pairing.revoked',
  /** A trial started (POST /api/trial): the new user and their key's id, never the key, nor the address. */
  'trial.started',
  /** An invite or a flight share made (never the code): who for, by whom, until when. */
  'invite.created',
  /** An invite redeemed: the new member (or, a share, the user who followed it), never the code. */
  'invite.redeemed',
  /** An invite or share revoked, by its maker or the owner. */
  'invite.revoked',
  /** A member removed by the owner: their keys revoked, devices and saved flights gone. */
  'user.removed',
  /** A flight shared straight with people on the server (shareFlightWith): by whom, with whom. */
  'flight.shared',
  /** A flight's straight shares stopped (unshareFlightWith). */
  'flight.unshared',
  /** A user renamed by the owner (the owner too), or with `cli users rename`: the name before and after. */
  'user.renamed',
  /** `cli users make-owner`: a member made the owner, and the owner a member. */
  'user.owner_changed',
  /** `cli users make-owner --merge`: a member folded into the owner (keys, flights, follows), then disabled. */
  'user.merged',
  /** `cli users disable`: a member's keys refused, nothing deleted. */
  'user.disabled',
  /** `cli users enable`: a disabled member's live keys work again. */
  'user.enabled',
  /** Settings changed the FlightAware key (its last 4 only) or the caps (before and after). */
  'settings.changed',
  /** Settings' Test Key: which key (the one in use, or one typed), and what FlightAware said. */
  'settings.key_tested',
  /**
   * The retention job's sweep, or a purge, of FlightAware's raw data
   * (retention/): how many rows of each it cleared, counts only.
   */
  'flightaware.retention',
] as const;

type ServerKind = (typeof KINDS)[number];

/** What the app reports it saw (reportClientEvents), recorded as client.<kind>. */
export const CLIENT_KINDS = [
  'push_received',
  'push_opened',
  'activity_started',
  'activity_updated',
  'activity_ended',
  'activity_dismissed',
  'token_registered',
  'alert_permission',
  'app_opened',
] as const;

export type ClientKind = (typeof CLIENT_KINDS)[number];

export type Kind = ServerKind | `client.${ClientKind}`;

/** A token as the trail shows it: its first 8 characters, never more. */
export const prefixOf = (token: string | null | undefined): string | null =>
  token === null || token === undefined ? null : token.slice(0, 8);

/** The most of a provider's answer kept per call, and of any event's detail. */
export const MAX_BODY_BYTES = 48 * 1024;
const MAX_DETAIL_BYTES = 64 * 1024;

const encoder = new TextEncoder();
const bytesOf = (text: string) => encoder.encode(text).length;

/**
 * A provider's answer as stored: as it came when it's under MAX_BODY_BYTES,
 * else its first part as text, marked truncated. JSON's NUL escapes are taken
 * out (Postgres' jsonb refuses them).
 */
export function boundedBody(body: unknown): unknown {
  if (body === undefined) {
    return null;
  }
  const text = (JSON.stringify(body) ?? 'null').replaceAll(String.raw`\u0000`, '');
  const bytes = bytesOf(text);
  if (bytes <= MAX_BODY_BYTES) {
    return JSON.parse(text);
  }
  return { truncated: true, bytes, head: text.slice(0, MAX_BODY_BYTES / 2) };
}

/** An event's detail as stored: plain JSON, at most MAX_DETAIL_BYTES (the rest dropped, saying so). */
export function boundedDetail(detail: Record<string, unknown>): Record<string, unknown> {
  const text = JSON.stringify(detail).replaceAll(String.raw`\u0000`, '');
  const bytes = bytesOf(text);
  if (bytes <= MAX_DETAIL_BYTES) {
    // Dates as ISO strings, undefined left out: what jsonb will hold.
    const parsed: unknown = JSON.parse(text);
    return typeof parsed === 'object' && parsed !== null ? { ...parsed } : {};
  }
  return { truncated: true, bytes, keys: Object.keys(detail) };
}
