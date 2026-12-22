import { capTone, type Tone } from '@/components/board/tone.ts';

import { type FlightDataLike, keyName } from './flight-data.ts';
import { ago, capMoney, clockTime, duration, money } from './text.ts';
import type { Connection } from './verdict.ts';

// The Overview's countdown, cards and strips, ported from the Mac app's
// Overview and SidebarText (platforms/macos/App/Models/Dashboard.swift) with
// their tests (overview.spec.ts, after DashboardTests.swift).

const two = (n: number) => String(n).padStart(2, '0');

/**
 * A countdown (a flight's next poll): "02:42" under an hour, "3:05:12" under a day,
 * "2D 04H" further, "NOW" when due, "—" with nothing planned (Overview.countdown).
 */
export function countdown(at: Date | null, now: Date): string {
  if (at === null) {
    return '—';
  }
  const left = Math.ceil((at.getTime() - now.getTime()) / 1000);
  if (left <= 0) {
    return 'NOW';
  }
  const hours = Math.floor(left / 3600);
  const minutes = Math.floor(left / 60) % 60;
  if (hours === 0) {
    return `${two(minutes)}:${two(left % 60)}`;
  }
  if (hours < 24) {
    return `${String(hours)}:${two(minutes)}:${two(left % 60)}`;
  }
  return `${String(Math.floor(hours / 24))}D ${two(hours % 24)}H`;
}

const CONNECTION_STATES: Record<Exclude<Connection, 'live'>, { text: string; tone: Tone }> = {
  connecting: { text: 'Connecting…', tone: 'late' },
  reconnecting: { text: 'Reconnecting…', tone: 'late' },
  offline: { text: 'Can’t reach the server', tone: 'broken' },
};

/** How the server is: "Running · up 3 d 4 h", or how the connection is (SidebarText.state). */
export function serverState(
  connection: Connection,
  startedAt: Date | undefined,
  now: Date,
): { text: string; tone: Tone } {
  if (connection !== 'live') {
    return CONNECTION_STATES[connection];
  }
  return {
    text: startedAt === undefined ? 'Running' : `Running · up ${duration(startedAt, now)}`,
    tone: 'ok',
  };
}

/** One day of a 30-day strip: its tone, and how tall (0–1). */
export interface StripDay {
  /** YYYY-MM-DD. */
  id: string;
  tone: Tone;
  level: number;
}

/** A day of `dailyActivity`, the parts the strips read. */
export interface ActivityDayLike {
  date: string;
  polls: number;
  pollsRefused: number;
  pollsFailed: number;
}

function pollTone(day: ActivityDayLike): Tone {
  if (day.pollsFailed > 0) {
    return 'broken';
  }
  if (day.pollsRefused > 0) {
    return 'late';
  }
  return day.polls > 0 ? 'ok' : 'neutral';
}

/** One of the Overview's cards: a label, a figure (`words` for one in words), a note, a tone. */
export interface OverviewCard {
  label: string;
  value?: string;
  words?: boolean;
  note: string;
  tone: Tone;
}

/** What the Overview's cards are worked out from. Undefined: not read yet. */
export interface CardsInput {
  connection: Connection;
  startedAt?: Date;
  /** This server's host: deplane.home. */
  host: string;
  usage?: {
    flightData: FlightDataLike;
    spentUsd: number;
    caps: { monthlyCapUsd: number };
    keyProvider?: string;
  };
  /** Today's polls (the last day of `dailyActivity`). */
  today?: ActivityDayLike;
  /** The paired phones (model/phones.ts's pairedPhones), names as phoneName says them. */
  phones?: readonly { name: string; lastUsedAt?: string | null }[];
  now: Date;
}

function serverCard({ connection, startedAt, host, now }: CardsInput): OverviewCard {
  const state = serverState(connection, startedAt, now);
  if (connection !== 'live') {
    return { label: 'Server', value: state.text, words: true, note: host, tone: state.tone };
  }
  return {
    label: 'Server',
    value: 'Running',
    words: true,
    note: startedAt === undefined ? host : `Up ${duration(startedAt, now)} · ${host}`,
    tone: 'ok',
  };
}

function providerCard(usage: CardsInput['usage']): OverviewCard {
  if (usage === undefined) {
    return { label: 'Flight data', note: 'Reading the month’s spend', tone: 'neutral' };
  }
  if (usage.flightData.madeUp) {
    return {
      label: 'Flight data',
      value: money(usage.spentUsd),
      note: `Made up and free until ${keyName(usage.keyProvider)} is added`,
      tone: 'neutral',
    };
  }
  // The provider's name as the server gives it, then the month against the cap.
  const cap = usage.caps.monthlyCapUsd;
  const month = cap > 0 ? `of ${capMoney(cap)} this month` : 'this month, no cap';
  return {
    label: 'Flight data',
    value: money(usage.spentUsd),
    note: `${usage.flightData.name} · ${month}`,
    tone: capTone(usage.spentUsd, cap),
  };
}

function pollsCard(today: ActivityDayLike | undefined): OverviewCard {
  if (today === undefined) {
    return { label: 'Polls today', note: 'Reading the day’s polls', tone: 'neutral' };
  }
  let note = today.polls > 0 ? 'None failed' : 'None yet today';
  if (today.pollsFailed > 0) {
    note = `${String(today.pollsFailed)} failed`;
  } else if (today.pollsRefused > 0) {
    note = `${String(today.pollsRefused)} held back by a cap`;
  }
  return { label: 'Polls today', value: String(today.polls), note, tone: pollTone(today) };
}

function phonesCard(phones: CardsInput['phones'], now: Date): OverviewCard {
  if (phones === undefined) {
    return { label: 'Phones', note: 'Reading the paired phones', tone: 'neutral' };
  }
  const value = String(phones.length);
  const seen = phones
    .filter((phone) => phone.lastUsedAt !== null && phone.lastUsedAt !== undefined)
    .toSorted((a, b) => Date.parse(b.lastUsedAt ?? '') - Date.parse(a.lastUsedAt ?? ''))[0];
  if (phones.length === 0) {
    return { label: 'Phones', value, note: 'None paired yet', tone: 'late' };
  }
  const note =
    seen === undefined
      ? 'Not seen yet'
      : `${seen.name} seen ${ago(new Date(seen.lastUsedAt ?? ''), now)}`;
  return { label: 'Phones', value, note, tone: 'ok' };
}

/** The Overview's four cards: the server, the provider's spend, today's polls, the phones. */
export const overviewCards = (input: CardsInput): OverviewCard[] => [
  serverCard(input),
  providerCard(input.usage),
  pollsCard(input.today),
  phonesCard(input.phones, input.now),
];

/** A tracked flight, with the times its line on the Overview reads. */
export interface TimedFlightLike {
  phase: string;
  departure?: {
    scheduledOut?: string | null;
    estimatedOut?: string | null;
    timeZone?: string | null;
  } | null;
  arrival?: {
    scheduledIn?: string | null;
    estimatedIn?: string | null;
    actualIn?: string | null;
    actualOn?: string | null;
    timeZone?: string | null;
  } | null;
}

/** A time in a zone, or nothing. */
const timeIn = (at: string | null | undefined, timeZone: string | null | undefined) =>
  at === null || at === undefined ? undefined : clockTime(new Date(at), timeZone ?? undefined);

/**
 * The time on a tracked flight's line, in the airport's zone: "lands 11:42
 * AM" in the air, "landed 8:58 AM", "dep 2:05 PM" (its estimate, else the
 * schedule), "—" when cancelled or not known.
 */
export function flightTime(flight: TimedFlightLike): string {
  const { departure, arrival } = flight;
  const zone = arrival?.timeZone;
  let text: string | undefined;
  switch (flight.phase) {
    case 'CANCELLED':
      return '—';
    case 'DEPARTED':
    case 'EN_ROUTE':
    case 'DIVERTED': {
      const at = timeIn(arrival?.estimatedIn ?? arrival?.scheduledIn, zone);
      text = at === undefined ? undefined : `lands ${at}`;
      break;
    }
    case 'LANDED':
    case 'ARRIVED': {
      // Down an hour with no gate time, it has only its wheels-on (the server's timesToShow).
      const gate = arrival?.actualIn ?? arrival?.estimatedIn ?? arrival?.scheduledIn;
      const at = timeIn(gate ?? arrival?.actualOn, zone);
      text = at === undefined ? undefined : `landed ${at}`;
      break;
    }
    default: {
      const at = timeIn(departure?.estimatedOut ?? departure?.scheduledOut, departure?.timeZone);
      text = at === undefined ? undefined : `dep ${at}`;
    }
  }
  return text ?? '—';
}

/** The polling card's strip: each day's polls against the busiest day's, amber with a refusal, red with a failure (Overview.pollStrip). */
export function pollStrip(days: readonly ActivityDayLike[]): StripDay[] {
  const most = Math.max(1, ...days.map((day) => day.polls));
  return days.map((day) => ({
    id: day.date,
    tone: pollTone(day),
    level: Math.max(0.2, day.polls / most),
  }));
}
