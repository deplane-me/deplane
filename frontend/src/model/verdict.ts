import type { Tone } from '@/components/board/tone.ts';

import { type AuditEventLike, detailNumber, detailString } from './events.ts';
import { type FlightDataLike, keyName } from './flight-data.ts';
import { type SetupStatus, setupVerdict } from './setup.ts';
import { ago, money } from './text.ts';

// The Overview's verdict, ported from the Mac app's Overview.verdict
// (platforms/macos/App/Models/Dashboard.swift) with its tests
// (verdict.spec.ts, after DashboardTests.swift). Where the Mac asks its own
// process (starting, restarting), the web asks its connection to the server
// (live/connection.ts).

/** The Overview's headline: a dot, a few words saying what's wrong (or that nothing is), one sentence. */
export interface Verdict {
  tone: Tone;
  title: string;
  detail: string;
  /** The title for the sidebar's status box, when it's too long for it. */
  short?: string;
}

/** How this page reaches the server (live/connection.ts's state). */
export type Connection = 'connecting' | 'live' | 'reconnecting' | 'offline';

/** Everything the verdict is worked out from. Undefined: not read yet. */
export interface VerdictInput {
  connection: Connection;
  /** `keyProvider`: the real provider a key turns on (serverInfo.realFlightData's name). */
  usage?: {
    flightData: FlightDataLike;
    exhausted: boolean;
    spentUsd: number;
    keyProvider?: string;
  };
  /** How many phones are paired (model/phones.ts's pairedPhones). */
  phones?: number;
  /** The last provider call (`latestAuditEvents(kinds: ["provider.call"], limit: 1)`). */
  lastCall?: AuditEventLike;
  /** The latest poll.finished. */
  lastPoll?: AuditEventLike;
  /** Whether anything was pushed in the days shown (dailyActivity's pushesSent). */
  pushed?: boolean;
  /** When a paired phone last reached the server (model/phones.ts's lastSeen). */
  phoneSeen?: Date | null;
  /** The server's setupStatus (model/setup.ts): a Preview Server, no key, no phone yet. */
  setup?: SetupStatus;
  /** A member (api/viewer.ts): told nothing of the server's. */
  member?: boolean;
  now: Date;
}

/** A phone unseen this long is worth saying so: 3 days. */
const PHONE_QUIET_MS = 3 * 86_400_000;

const CHECKING: Verdict = {
  tone: 'neutral',
  title: 'Checking…',
  detail: 'Reading the server’s status.',
};

/** A member's verdict while connected: the server's spend, phones and polls are the admin's. */
const CONNECTED: Verdict = {
  tone: 'ok',
  title: 'Connected',
  detail: 'Your flights update here as the server tracks them.',
};

/** What the connection says, before anything the server does. */
const CONNECTION_VERDICTS: Record<Exclude<Connection, 'live'>, Verdict> = {
  offline: {
    tone: 'broken',
    title: 'Server unreachable',
    detail: 'This page can’t reach the server. It keeps trying.',
  },
  reconnecting: {
    tone: 'late',
    title: 'Reconnecting',
    detail: 'The server’s updates stopped coming. This page is reconnecting.',
  },
  connecting: CHECKING,
};

/** The provider refusing the key (named as the server names it), or the month's cap reached. */
function providerVerdict(
  usage: NonNullable<VerdictInput['usage']>,
  lastCall: AuditEventLike | undefined,
): Verdict | undefined {
  const http = lastCall === undefined ? undefined : detailNumber(lastCall, 'httpStatus');
  if (!usage.flightData.madeUp && (http === 401 || http === 403)) {
    const { name } = usage.flightData;
    return {
      tone: 'broken',
      title: `${name} key refused`,
      detail: `${name} turned the key down (${String(http)}). Check it in Settings: until then flights aren’t polled.`,
    };
  }
  if (usage.exhausted) {
    return {
      tone: 'late',
      title: 'Monthly cap reached',
      detail: `${money(usage.spentUsd)} spent: only stored flight data is served until the month starts over. Raise the cap in Settings.`,
    };
  }
  return undefined;
}

/** No phone, or one not seen for days. */
function phoneVerdict(
  phones: number,
  seen: Date | null | undefined,
  now: Date,
): Verdict | undefined {
  if (phones === 0) {
    return {
      tone: 'late',
      title: 'No iPhone paired',
      detail: 'Pair your iPhone to follow your flights from this server.',
    };
  }
  if (seen === null || seen === undefined || now.getTime() - seen.getTime() < PHONE_QUIET_MS) {
    return undefined;
  }
  const days = Math.floor((now.getTime() - seen.getTime()) / 86_400_000);
  const day = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium' }).format(seen);
  return {
    tone: 'late',
    title: `iPhone not seen for ${String(days)} days`,
    detail: `The server is fine; your iPhone hasn’t reached it since ${day}.`,
  };
}

/** The last poll failing. */
function pollVerdict(lastPoll: AuditEventLike | undefined): Verdict | undefined {
  if (lastPoll === undefined) {
    return undefined;
  }
  const outcome = detailString(lastPoll, 'outcome');
  if (outcome !== 'failed' && outcome !== 'error') {
    return undefined;
  }
  const message = detailString(lastPoll, 'message');
  return {
    tone: 'late',
    title: 'Polls failing',
    detail: `The last poll failed${message === undefined ? '.' : `: ${message}`}`,
  };
}

/** The verdict: what's wrong, most important first, else "All normal" (Overview.verdict). */
export function verdict(input: VerdictInput): Verdict {
  const { usage, phones } = input;
  if (input.connection !== 'live') {
    return CONNECTION_VERDICTS[input.connection];
  }
  // A member (a friend the owner invited) is told neither: the connection is theirs to know.
  if (input.member === true) {
    return CONNECTED;
  }
  // A Preview Server reads neither spend nor phones.
  if (input.setup?.previewOnly === true) {
    return setupVerdict(input.setup) ?? CHECKING;
  }
  if (usage === undefined || phones === undefined) {
    return CHECKING;
  }
  return (
    providerVerdict(usage, input.lastCall) ??
    setupVerdict(input.setup) ??
    phoneVerdict(phones, input.phoneSeen, input.now) ??
    pollVerdict(input.lastPoll) ?? { tone: 'ok', title: 'All normal', detail: allNormal(input) }
  );
}

/** "The server, live flight data, pushes and your iPhone are all working. Last poll 2 min ago." */
function allNormal(input: VerdictInput): string {
  const live = input.usage?.flightData.madeUp === false;
  const parts = ['The server'];
  if (live) {
    parts.push('live flight data');
  }
  if (input.pushed === true) {
    parts.push('pushes');
  }
  parts.push('your iPhone');
  let sentence =
    parts.length === 2
      ? `${parts.join(' and ')} are working.`
      : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1) ?? ''} are all working.`;
  if (!live) {
    sentence += ` Flights are made up (and free) until you add ${keyName(input.usage?.keyProvider)}.`;
  }
  if (input.lastPoll !== undefined) {
    sentence += ` Last poll ${ago(new Date(input.lastPoll.at), input.now)}.`;
  }
  return sentence;
}
