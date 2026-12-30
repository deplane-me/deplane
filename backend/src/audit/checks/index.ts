import { activityCurrent, activityEnd, activityRedraw, activityStart } from './activities.js';
import { alertWarranted, alertWording, checkinReminder, leaveAlerts } from './alerts.js';
import { activityConnection, activityPriority, staleDate } from './freshness.js';
import { alertMissed, alertRepeated, flipFlop } from './news.js';
import { phoneSaw } from './phone.js';
import { cost, pollCadence, pollOutcome, readPaid, usualOnce } from './polling.js';
import { refreshRate } from './refresh.js';
import { apns, outboxStuck, switches } from './sending.js';
import type { Check, CheckContext, Finding, TrailEvent } from './shared.js';
import { transitions } from './state.js';

// The audit trail's checks: plain functions over a timeline (one flight's,
// or a window's), each a rule from PUSH-CONTRACT.md, CONTRACT.md or the code
// it checks, said in words beside it. A finding names the events it's about
// and is certain (the trail shows something wrong) or "look" (odd, often the
// provider's doing, worth a person's eye). They read only the events, so
// they run the same on the server (audit.resolver.ts) as over a trail
// doctored in a test (checks.spec.ts).

export type { CheckContext, Finding, TrailEvent } from './shared.js';

/** Every check, in the order findings are listed. */
export const CHECKS: readonly Check[] = [
  alertWarranted,
  alertWording,
  alertMissed,
  alertRepeated,
  flipFlop,
  checkinReminder,
  leaveAlerts,
  activityCurrent,
  activityStart,
  activityEnd,
  activityRedraw,
  activityPriority,
  staleDate,
  activityConnection,
  pollCadence,
  pollOutcome,
  cost,
  readPaid,
  usualOnce,
  transitions,
  apns,
  switches,
  outboxStuck,
  refreshRate,
  phoneSaw,
];

/** Runs every check over a timeline, certain findings first. */
export function runChecks(events: TrailEvent[], context: CheckContext): Finding[] {
  const sorted = events.toSorted((a, b) => a.at.getTime() - b.at.getTime() || a.id - b.id);
  return CHECKS.flatMap((each) => each.run(sorted, context)).toSorted(
    (a, b) => Number(a.severity === 'look') - Number(b.severity === 'look'),
  );
}

/** How many of each kind of event, and the timeline's spend: one line of what happened. */
export function summarize(events: TrailEvent[], findings: Finding[]) {
  const counts: Record<string, number> = {};
  const bump = (key: string, by = 1) => {
    counts[key] = (counts[key] ?? 0) + by;
  };
  let spentUsd = 0;
  for (const event of events) {
    bump(event.kind);
    const { detail } = event;
    const sub = detail.outcome ?? detail.result ?? detail.push;
    if (typeof sub === 'string') {
      bump(`${event.kind}:${sub}`);
    }
    if (event.kind === 'ingest' && Array.isArray(detail.reported)) {
      bump('changes', detail.reported.length);
    }
    if (event.kind === 'provider.call' && typeof detail.costUsd === 'number') {
      spentUsd += detail.costUsd;
    }
  }
  for (const each of findings) {
    bump(`findings:${each.severity}`);
  }
  return { counts, spentUsd: Math.round(spentUsd * 10_000) / 10_000 };
}
