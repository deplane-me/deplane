import { minutes } from '../../time.js';
import { settledElsewhere } from './sending.js';
import {
  AttemptDetail,
  type Check,
  finding,
  type Finding,
  parse,
  type TrailEvent,
} from './shared.js';

// Silent refreshes (push/refresh.ts): coalesced per device, so a burst of
// changes wakes the app once.

// The trail's apns.attempt is written just after the row is marked sent, so
// two a full 10 minutes apart can read a moment less.
const SLACK_MS = 30_000;
const DONE = new Set(['sent', 'dropped', 'failed']);

const isRefresh = (event: TrailEvent, kind: string) =>
  event.kind === kind && event.detail.push === 'refresh' && event.deviceId !== null;

/** A refresh queued while another to the same device was still unsent. */
function queuedOverOpen(events: TrailEvent[], name: string): Finding[] {
  const settled = settledElsewhere(events);
  const open = new Map<string, TrailEvent>();
  const out: Finding[] = [];
  for (const event of events) {
    const device = event.deviceId ?? '';
    if (isRefresh(event, 'apns.attempt')) {
      const result = parse(AttemptDetail, event)?.result ?? '';
      if (DONE.has(result) && open.get(device)?.outboxId === event.outboxId) {
        open.delete(device);
      }
    } else if (isRefresh(event, 'push.queued')) {
      const waiting = open.get(device);
      if (waiting !== undefined && (waiting.outboxId === null || !settled.has(waiting.outboxId))) {
        const message = `A second refresh queued for ${device.slice(0, 8)} while outbox row ${String(waiting.outboxId)} was unsent`;
        out.push(finding(name, 'certain', message, [waiting, event]));
      }
      open.set(device, event);
    }
  }
  return out;
}

/** Two refreshes sent to the same device less than 10 minutes apart. */
function sentTooClose(events: TrailEvent[], name: string): Finding[] {
  const last = new Map<string, TrailEvent>();
  const out: Finding[] = [];
  for (const event of events) {
    if (!isRefresh(event, 'apns.attempt') || parse(AttemptDetail, event)?.result !== 'sent') {
      continue;
    }
    const device = event.deviceId ?? '';
    const before = last.get(device);
    const gap = before === undefined ? Infinity : event.at.getTime() - before.at.getTime();
    if (gap < minutes(10) - SLACK_MS) {
      const message = `Refreshes to ${device.slice(0, 8)} ${String(Math.round(gap / 60_000))} min apart`;
      out.push(finding(name, 'certain', message, [before, event]));
    }
    last.set(device, event);
  }
  return out;
}

export const refreshRate: Check = {
  name: 'refresh-rate',
  rule: 'A device has at most one silent refresh waiting at a time (a second is skipped while one is unsent), and refreshes reach it at most once every 10 minutes (one after a shorter gap is held until then).',
  run(events) {
    return [...queuedOverOpen(events, this.name), ...sentTooClose(events, this.name)];
  },
};
