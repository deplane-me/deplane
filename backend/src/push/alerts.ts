import type { Change } from '../flights/changes.js';
import type { Times } from '../providers/observation.js';
import { type PushView, titleOf } from './view.js';

// Alerts, as plain functions (alerts.spec.ts): one notification for an
// ingest's changes when any of them is news, as PUSH-CONTRACT.md has it.

// News when the diff reports them. Not news: the aircraft's registration or
// type, or a scheduled runway time (the gate times are what a traveller
// goes by; a runway schedule moves a few minutes on many polls).
const NEWS = new Set([
  'phase',
  'divertedTo',
  'departure.terminal',
  'departure.gate',
  'arrival.terminal',
  'arrival.gate',
  'arrival.baggage',
  'departure.actualOut',
  'departure.actualOff',
  'arrival.actualOn',
  'arrival.actualIn',
  'departure.scheduledOut',
  'departure.estimatedOut',
  'arrival.scheduledIn',
  'arrival.estimatedIn',
]);

const noGateDeparture = (times: Times) =>
  times.scheduledOut === null && times.estimatedOut === null;
const noGateArrival = (times: Times) => times.scheduledIn === null && times.estimatedIn === null;

// A runway estimate's move is news only for a flight with no gate time at
// that end: otherwise the gate time's move says it, and once is enough.
const RUNWAY_PLANS: Record<string, (times: Times) => boolean> = {
  'departure.estimatedOff': noGateDeparture,
  'arrival.estimatedOn': noGateArrival,
};

// What the provider stops giving isn't news: a gate, terminal or belt going
// to nothing (state.ts keeps the last one, but after a diversion the old
// airport's go).
const SHOWN = new Set([
  'departure.terminal',
  'departure.gate',
  'arrival.terminal',
  'arrival.gate',
  'arrival.baggage',
]);
const removed = (change: Change) => SHOWN.has(change.field) && change.new === null;

/** The changes worth a notification, in the order the diff found them. */
export function newsOf(changes: readonly Change[], times: Times): Change[] {
  return changes.filter(
    (change) =>
      !removed(change) &&
      (NEWS.has(change.field) || (RUNWAY_PLANS[change.field]?.(times) ?? false)),
  );
}

const departed = (times: Times) => times.actualOut !== null || times.actualOff !== null;

/** Time-sensitive (it breaks through Focus) for a cancellation, a diversion, a gate change before departure. */
function interruptionOf(view: PushView, news: readonly Change[]): 'time-sensitive' | 'active' {
  const urgent = news.some(
    (change) =>
      (change.field === 'phase' && (change.new === 'CANCELLED' || change.new === 'DIVERTED')) ||
      (change.field === 'divertedTo' && change.new !== null) ||
      (change.field === 'departure.gate' &&
        change.old !== null &&
        change.new !== null &&
        !departed(view.times)),
  );
  return urgent ? 'time-sensitive' : 'active';
}

export interface AlertPayload {
  aps: {
    alert: { title: string; body: string };
    sound: 'default';
    'thread-id': string;
    'interruption-level': 'time-sensitive' | 'active';
  };
  flightId: string;
}

/** Who shared a followed flight (docs/PUSH-CONTRACT.md, "Friends' flights"). */
export interface SharedBy {
  id: string;
  name: string;
}

/**
 * An alert as a follower gets it: a friend's flight, said so in its title
 * ("Sam’s flight · UA 60 · SFO to MEL"), and marked `followed: true` with
 * `sharedBy`, so the app can tell it from its user's own flights.
 */
export const followerAlert = (
  alert: AlertPayload,
  sharedBy: SharedBy,
): AlertPayload & { followed: true; sharedBy: SharedBy } => ({
  ...alert,
  aps: {
    ...alert.aps,
    alert: { ...alert.aps.alert, title: `${sharedBy.name}’s flight · ${alert.aps.alert.title}` },
  },
  followed: true,
  sharedBy,
});

/** One alert for an ingest's changes, or undefined when none of them is news. */
export function alertOf(view: PushView, changes: readonly Change[]): AlertPayload | undefined {
  const news = newsOf(changes, view.times);
  if (news.length === 0) {
    return undefined;
  }
  return {
    aps: {
      alert: { title: titleOf(view), body: news.map((change) => change.text).join('. ') },
      sound: 'default',
      'thread-id': view.flightId,
      'interruption-level': interruptionOf(view, news),
    },
    flightId: view.flightId,
  };
}

/** The one alert sendTestNotification sends. */
export const testAlert = (): AlertPayload => ({
  aps: {
    alert: { title: 'Deplane', body: 'Notifications from the server work.' },
    sound: 'default',
    'thread-id': 'test',
    'interruption-level': 'active',
  },
  flightId: '',
});
