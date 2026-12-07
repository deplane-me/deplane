import type { Tone } from '@/components/board/tone.ts';
import type { PushSettingsQuery } from '@/gql/graphql.ts';

// Settings' Notifications card in words: where this server's pushes go
// (pushSettings, set by its environment's PUSH), whether that's Deplane's own
// relay or the owner's, and the relay's state just now.

export type PushSettings = PushSettingsQuery['pushSettings'];

export const OURS =
  'The App Store Deplane app only receives notifications sent through our relay. Nothing but the notification passes through it; it keeps nothing.';
export const YOURS =
  'For an iPhone app you build and sign yourself: Apple only delivers to an app from the key of the team that signed it. Run relay/ with your key, or give this server the key.';
export const OFF = 'No notifications or Live Activity updates.';

export interface NotificationsView {
  /** Where they go: "Deplane push relay (ours)", "Your own relay", "Your own APNs key", "Off". */
  title: string;
  /** The relay's address, beside the title. */
  url: string | null;
  /** What follows from it. */
  about: string;
  /** The relay's state just now (RELAY only). */
  status: { tone: Tone; text: string } | null;
}

function relayStatus(settings: PushSettings): NotificationsView['status'] {
  const relay = settings.relay;
  if (relay === null) {
    return null;
  }
  if (!relay.reachable) {
    return {
      tone: 'broken',
      text: relay.error === null ? 'Not reachable' : `Not reachable (${relay.error})`,
    };
  }
  if (!relay.servesTopic) {
    return { tone: 'late', text: `Doesn’t serve ${settings.topic}` };
  }
  return {
    tone: 'ok',
    text: relay.version === null ? 'Reachable' : `Reachable · ${relay.version}`,
  };
}

/** A phone's test, as sendTestNotifications answers it. */
export interface TestResult {
  name: string | null;
  sent: boolean;
  reason: string | null;
}

/** How long Send a Test waits after a test before it can go again: the relay limits /v1/test. */
export const TEST_COOLDOWN_MS = 5000;

/**
 * Why Send a Test can't go now, or null when it can: pushes off, a relay
 * that doesn't answer, or no phone to send to.
 */
export function testBlock(settings: PushSettings): string | null {
  if (settings.mode === 'OFF') {
    return 'Pushes are off.';
  }
  if (settings.mode === 'RELAY' && settings.relay?.reachable !== true) {
    return 'The relay isn’t reachable.';
  }
  if (settings.notifiableDevices === 0) {
    return 'No phones with notifications on.';
  }
  return null;
}

/** What Send a Test does, when it can: "Sends a test notification to 2 phones." */
export const testAbout = (phones: number): string =>
  `Sends a test notification to ${phones === 1 ? '1 phone' : `${String(phones)} phones`}.`;

const phoneName = (result: TestResult): string => result.name ?? 'Unnamed phone';

/** One line for a test's results: "Sent to Dale’s iPhone", "Dale’s iPad: BadDeviceToken", both. */
export function testResultLine(results: readonly TestResult[]): { tone: Tone; text: string } {
  if (results.length === 0) {
    return { tone: 'late', text: 'No phones to send to.' };
  }
  const sent = results.filter((each) => each.sent);
  const failed = results.filter((each) => !each.sent);
  const parts = [
    ...(sent.length === 0 ? [] : [`Sent to ${sent.map((each) => phoneName(each)).join(', ')}`]),
    ...failed.map((each) => `${phoneName(each)}: ${each.reason ?? 'not sent'}`),
  ];
  const tone: Tone = failed.length === 0 ? 'ok' : sent.length === 0 ? 'broken' : 'late';
  return { tone, text: parts.join(' · ') };
}

export function notificationsView(settings: PushSettings): NotificationsView {
  if (settings.mode === 'OFF') {
    return { title: 'Off', url: null, about: OFF, status: null };
  }
  if (settings.mode === 'APNS') {
    return { title: 'Your own APNs key', url: null, about: YOURS, status: null };
  }
  return {
    title: settings.ours ? 'Deplane push relay (ours)' : 'Your own relay',
    url: settings.relayUrl,
    about: settings.ours ? OURS : YOURS,
    status: relayStatus(settings),
  };
}
