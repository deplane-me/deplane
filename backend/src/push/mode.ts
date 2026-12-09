// Where pushes go (PUSH): straight to Apple with this server's own APNs key
// (`apns`), through a push relay that holds the key (`relay`: relay/ in this
// repo), or nowhere (`off`). The App Store app only takes pushes signed with
// its team's key, so a server anyone else runs pushes through Deplane's own
// relay; docs/DESIGN.md, "Pushes".

import { underTest } from '../providers/aeroapi/guard.js';

export type PushMode = 'apns' | 'relay' | 'off';

/**
 * Deplane's own relay, the one the App Store app needs: relay/'s image,
 * public at relay.deplane.me (relay/README.md).
 */
export const OUR_PUSH_RELAY_URL = 'https://relay.deplane.me';

interface PushVars {
  PUSH?: PushMode | undefined;
  APNS_KEY?: string | undefined;
  PUSH_RELAY_URL?: string | undefined;
  PREVIEW_ONLY?: 'on' | 'off' | undefined;
}

/**
 * PUSH, or when it's unset: apns with a key, else relay, through
 * PUSH_RELAY_URL or else Deplane's own relay, so a server started with
 * nothing set reaches the App Store app. A Preview Server with none of them
 * set stays off, as it was before the relay became the default.
 */
export function pushModeOf(env: PushVars): PushMode {
  if (env.PUSH !== undefined) {
    return env.PUSH;
  }
  if (env.APNS_KEY !== undefined) {
    return 'apns';
  }
  if (env.PUSH_RELAY_URL !== undefined) {
    return 'relay';
  }
  return env.PREVIEW_ONLY === 'on' ? 'off' : 'relay';
}

/** The relay pushes go through: PUSH_RELAY_URL, else Deplane's own; undefined unless the mode is relay. */
export function pushRelayUrlOf(env: PushVars): string | undefined {
  return pushModeOf(env) === 'relay' ? (env.PUSH_RELAY_URL ?? OUR_PUSH_RELAY_URL) : undefined;
}

/** A relay's base URL, without a trailing slash: `${base}/v1/push`. */
export const relayBase = (url: string): string => url.replace(/\/+$/u, '');

/** Whether a relay URL is Deplane's own (by its origin: a trailing slash or a path don't matter). */
export function isOurRelay(url: string): boolean {
  return URL.canParse(url) && new URL(url).origin === new URL(OUR_PUSH_RELAY_URL).origin;
}

/**
 * What's wrong with PUSH, as [variable, message] (env.ts's check): apns needs
 * the APNs key (all three settings); and PUSH_RELAY_URL is never Deplane's
 * own relay under tests or CI, which would reach Apple. (With no
 * PUSH_RELAY_URL, the default, the relay client refuses it there instead:
 * relay-client.ts.)
 */
export function pushIssues(
  env: PushVars & { APNS_KEY_ID?: string | undefined; APNS_TEAM_ID?: string | undefined },
): [string, string][] {
  const issues: [string, string][] = [];
  // Some but not all three is env.ts's apnsIssues' to say.
  const none = [env.APNS_KEY, env.APNS_KEY_ID, env.APNS_TEAM_ID].every((v) => v === undefined);
  if (env.PUSH === 'apns' && none) {
    issues.push(['APNS_KEY', 'PUSH=apns needs APNS_KEY, APNS_KEY_ID and APNS_TEAM_ID']);
  }
  if (underTest() && env.PUSH_RELAY_URL !== undefined && isOurRelay(env.PUSH_RELAY_URL)) {
    issues.push([
      'PUSH_RELAY_URL',
      'Deplane’s own push relay is refused under tests and CI: point PUSH_RELAY_URL at a stub',
    ]);
  }
  return issues;
}

// The apps this server pushes to, by bundle id (the APNs topic): APNS_TOPIC,
// the default, and any more of the same team's in APNS_TOPICS (Deplane Dev
// beside the App Store app). Each phone registers the one its tokens are
// for (RegisterDeviceInput.topic, docs/PUSH-CONTRACT.md); its pushes go to
// that one.

const LIVE_ACTIVITY = '.push-type.liveactivity';

/** APNS_TOPIC, then each of APNS_TOPICS (comma-separated, trimmed, empty ones left out), each once. */
export function topicsOf(topic: string, more?: string): string[] {
  const listed = (more ?? '')
    .split(',')
    .map((each) => each.trim())
    .filter((each) => each !== '');
  return [...new Set([topic, ...listed])];
}

/** The topic an app's Live Activity pushes go to. */
export const activityTopicOf = (topic: string): string => `${topic}${LIVE_ACTIVITY}`;

/** The app a push's topic is for: its bundle id, without a Live Activity's suffix. */
export const appOf = (pushTopic: string): string =>
  pushTopic.endsWith(LIVE_ACTIVITY) ? pushTopic.slice(0, -LIVE_ACTIVITY.length) : pushTopic;
