import type { Tone } from '@/components/board/tone.ts';

import { ago } from './text.ts';

// Paired phones as the board counts them, after the Mac app's PairedPhones
// (platforms/macos/App/Models/Policies.swift), and the keys that aren't
// phones: the CLI's, a script's, the Mac app's own.

interface DeviceLike {
  name: string;
  current: boolean;
  lastUsedAt?: string | null;
  /** Made by redeeming a pairing code (the backend's PairedDevice.paired). */
  paired?: boolean | null;
}

/** The Mac app's own key's name: not a phone. */
const MAC_APP_KEY = 'mac-app';

/** A key named as a pairing names a phone's: "phone", "phone: Dale’s iPhone". */
const PHONE_NAME = /^phone(?::|$)/u;

/** A key a browser got by signing in with a pairing code: "browser: Web browser (Firefox)". */
const BROWSER_NAME = /^browser(?::|$)/u;

/**
 * Whether a key is a phone's: one a pairing code made, or one named as the
 * pairing names them (`cli api-keys create --name phone`, docs/development.md's way to
 * key a phone by hand). Never the one asking, the Mac app's, or a browser's.
 */
export function isPhone(device: DeviceLike): boolean {
  if (device.current || device.name === MAC_APP_KEY || BROWSER_NAME.test(device.name.trim())) {
    return false;
  }
  return device.paired === true || PHONE_NAME.test(device.name.trim());
}

/** The keys that are phones. */
export const pairedPhones = <T extends DeviceLike>(devices: readonly T[]): T[] =>
  devices.filter((device) => isPhone(device));

/** The keys that work but aren't phones: the CLI's, scripts', the Mac app's (never the one asking). */
export const apiKeys = <T extends DeviceLike>(devices: readonly T[]): T[] =>
  devices.filter((device) => !device.current && !isPhone(device));

/** What a phone is called: "phone: Dale’s iPhone" is "Dale’s iPhone"; one with no name is "A phone". */
export function phoneName(device: Pick<DeviceLike, 'name'>): string {
  const name = device.name.trim();
  if (!PHONE_NAME.test(name)) {
    return name;
  }
  const rest = name.slice('phone'.length).replace(/^:/u, '').trim();
  return rest === '' ? 'A phone' : rest;
}

/** What a key that isn't a phone is called: the Mac app's in words, the rest as named. */
export const keyName = (device: Pick<DeviceLike, 'name'>): string =>
  device.name === MAC_APP_KEY ? 'Deplane Server (Mac app)' : device.name;

/** When any phone last reached the server; null if none has. */
export function lastSeen(devices: readonly DeviceLike[]): Date | null {
  const times = pairedPhones(devices)
    .map((device) => device.lastUsedAt)
    .filter((at): at is string => at !== null && at !== undefined)
    .map((at) => Date.parse(at));
  return times.length === 0 ? null : new Date(Math.max(...times));
}

const DAY_MS = 86_400_000;
/** Unseen this long, a phone is worth a look (the Overview's verdict says so too). */
const QUIET_MS = 3 * DAY_MS;

/**
 * A phone's last contact as a status: "Seen 1 min ago" in green within a
 * day, grey after, amber past 3 days; "Never seen" grey. Any request with
 * its key counts, to the minute (the backend's lastUsedAt).
 */
export function seenStatus(
  lastUsedAt: string | null | undefined,
  now: Date,
): { text: string; tone: Tone } {
  if (lastUsedAt === null || lastUsedAt === undefined) {
    return { text: 'Never seen', tone: 'neutral' };
  }
  const at = new Date(lastUsedAt);
  const since = now.getTime() - at.getTime();
  const tone: Tone = since < DAY_MS ? 'ok' : since < QUIET_MS ? 'neutral' : 'late';
  return { text: `Seen ${ago(at, now)}`, tone };
}

/** A key's last use in a sentence: "Used 4 min ago", "Never used". */
export const usedText = (lastUsedAt: string | null | undefined, now: Date): string =>
  lastUsedAt === null || lastUsedAt === undefined
    ? 'Never used'
    : `Used ${ago(new Date(lastUsedAt), now)}`;

const DAY = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' });

/** "Paired Nov 3" for a phone, "Made Nov 3" for a key. */
export const madeText = (createdAt: string, phone: boolean): string => {
  const at = Date.parse(createdAt);
  return Number.isNaN(at) ? '' : `${phone ? 'Paired' : 'Made'} ${DAY.format(at)}`;
};
