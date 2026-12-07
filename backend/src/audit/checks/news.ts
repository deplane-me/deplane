import type { z } from 'zod';

import { newsOf } from '../../push/alerts.js';
import { minutes } from '../../time.js';
import {
  causedBy,
  type Check,
  devicesAt,
  finding,
  type Finding,
  IngestDetail,
  ofKind,
  pair,
  parse,
  QueuedDetail,
  Reported,
  SkippedDetail,
  timesOf,
  type TrailEvent,
} from './shared.js';

// Whether news was told once and only once: no news left untold, none told
// twice, none told both ways because the provider changed its mind.

/** Whether an ingest's follow-ups say no alert could go at all (APNs off, not saved, no device). */
const noneCouldGo = (after: TrailEvent[]) =>
  after.some((each) => {
    const skip = each.kind === 'push.skipped' ? parse(SkippedDetail, each) : undefined;
    return skip?.push === 'any' || (skip?.push === 'alert' && each.deviceId === null);
  });

/** The devices an ingest's alert was decided for, sent or not. */
const decidedFor = (after: TrailEvent[]) =>
  new Set(
    after
      .filter((each) => (parse(QueuedDetail, each) ?? parse(SkippedDetail, each))?.push === 'alert')
      .map((each) => each.deviceId),
  );

export const alertMissed: Check = {
  name: 'alert-missed',
  rule: 'An ingest of a saved flight that reported news is followed by an alert to each device whose notifications are on with a token, or by a push.skipped saying why not (APNs not configured, not saved, no device, a switch off).',
  run(events) {
    const devices = devicesAt(events);
    return ofKind(events, 'ingest').flatMap((ingest): Finding[] => {
      const detail = parse(IngestDetail, ingest);
      const news = detail === undefined ? [] : newsOf(detail.reported, timesOf(detail.after));
      const after = causedBy(events, ingest);
      if (news.length === 0 || noneCouldGo(after)) {
        return [];
      }
      const decided = decidedFor(after);
      if (decided.size === 0) {
        const fields = news.map((change) => change.field).join(', ');
        return [finding(this.name, 'certain', `News (${fields}) and no alert decided`, [ingest])];
      }
      return [...devices(ingest.at, ingest.id).entries()]
        .filter(
          ([id, device]) => device.notifications && device.apnsToken !== null && !decided.has(id),
        )
        .map(([id]) =>
          finding(
            this.name,
            'certain',
            `No alert to ${id.slice(0, 8)}, whose notifications are on`,
            [ingest],
          ),
        );
    });
  },
};

type Told = Map<string, { value: string | null; event: TrailEvent }>;

/** A field reported anew (to another value) is news again: what was told of it is forgotten. */
function forget(told: Map<string, Told>, ingest: TrailEvent) {
  for (const [key, fields] of told) {
    if (key.endsWith(`|${ingest.legId ?? ''}`)) {
      for (const change of parse(IngestDetail, ingest)?.reported ?? []) {
        if (fields.get(change.field)?.value !== change.new) {
          fields.delete(change.field);
        }
      }
    }
  }
}

export const alertRepeated: Check = {
  name: 'alert-repeated',
  rule: 'No device is told the same news twice: an alert whose every item (field and new value) that device was already alerted, with nothing else reported for those fields in between, is a repeat.',
  run(events) {
    const out: Finding[] = [];
    const told = new Map<string, Told>();
    for (const event of events) {
      if (event.kind === 'ingest') {
        forget(told, event);
      }
      const news = event.kind === 'push.queued' ? parse(QueuedDetail, event) : undefined;
      if (news?.push !== 'alert' || (news.news ?? []).length === 0) {
        continue;
      }
      const fields: Told = told.get(pair(event)) ?? new Map();
      told.set(pair(event), fields);
      const items = news.news ?? [];
      const earlier = items.map((item) => fields.get(item.field));
      if (earlier.every((each, index) => each?.value === items[index]?.new && each !== undefined)) {
        const text = items.map((item) => item.text).join('. ');
        const was = earlier.map((each) => each?.event);
        out.push(finding(this.name, 'certain', `Told this already: ${text}`, [event, ...was]));
      }
      for (const item of items) {
        fields.set(item.field, { value: item.new, event });
      }
    }
    return out;
  },
};

type Change = z.infer<typeof Reported>;

export const flipFlop: Check = {
  name: 'flip-flop',
  rule: 'A field reported A → B and then back to A in the same poll is the provider changing its mind mid-poll, and shouldn’t have been told both ways; within 30 minutes it’s worth a look (was each alert right?).',
  run(events) {
    const out: Finding[] = [];
    const last = new Map<string, { change: Change; event: TrailEvent }>();
    for (const event of ofKind(events, 'ingest')) {
      for (const change of parse(IngestDetail, event)?.reported ?? []) {
        const key = `${event.legId ?? ''}|${change.field}`;
        const before = last.get(key);
        last.set(key, { change, event });
        const back =
          before !== undefined &&
          before.change.old === change.new &&
          before.change.new === change.old &&
          event.at.getTime() - before.event.at.getTime() <= minutes(30);
        if (!back) {
          continue;
        }
        const same = before.event.correlationId === event.correlationId;
        const message = `${change.field} went ${String(before.change.old)} → ${String(before.change.new)} and back${same ? ' in the same poll' : ' within 30 minutes'}`;
        out.push(finding(this.name, same ? 'certain' : 'look', message, [before.event, event]));
      }
    }
    return out;
  },
};
