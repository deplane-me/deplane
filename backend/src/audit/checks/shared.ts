import { z } from 'zod';

import { flightPhase } from '../../flights/flights.table.js';
import type { PollSchedule } from '../../flights/poll-schedule.js';
import {
  emptyTimes,
  TIME_FIELDS,
  type TimeField,
  type Times,
} from '../../providers/observation.js';

// What every check works from: a timeline's events, the details they read
// (parsed loosely: an event that doesn't parse is skipped by the check, never
// a crash), and the helpers they share. checks/index.ts lists the checks.

export interface TrailEvent {
  id: number;
  at: Date;
  dataSource: string;
  kind: string;
  legId: string | null;
  flightId: string | null;
  deviceId: string | null;
  correlationId: string;
  causeId: number | null;
  callId: number | null;
  outboxId: number | null;
  summary: string;
  detail: Record<string, unknown>;
}

/** certain: the trail shows something wrong. look: odd, often the provider's doing, worth a person's eye. */
export type Severity = 'certain' | 'look';

export interface Finding {
  check: string;
  severity: Severity;
  message: string;
  eventIds: number[];
}

export interface CheckContext {
  /** Where the timeline ends: now, or the window's end. Something "never happened" only before this. */
  until: Date;
  /** The poll schedule the app runs on: the shipped one unless said (poll-schedule.ts). */
  schedule?: PollSchedule;
}

export interface Check {
  name: string;
  /** The rule, in words. */
  rule: string;
  run: (events: TrailEvent[], context: CheckContext) => Finding[];
}

const value = z.union([z.string(), z.number(), z.null()]);
const Snapshot = z.record(z.string(), value);

export const Reported = z.looseObject({
  field: z.string(),
  old: z.string().nullable(),
  new: z.string().nullable(),
  text: z.string(),
});

export const IngestDetail = z.looseObject({
  source: z.string(),
  phase: z.object({ before: z.string().nullable(), after: z.string() }),
  before: Snapshot.nullable(),
  after: Snapshot,
  reported: z.array(Reported),
  zones: z.object({ origin: z.string(), destination: z.string() }).nullable(),
});

export const QueuedDetail = z.looseObject({
  push: z.string(),
  priority: z.number(),
  payload: z.looseObject({ aps: z.record(z.string(), z.unknown()) }),
  news: z.array(Reported).optional(),
  reason: z.string().optional(),
  previous: z.unknown().optional(),
  supersedes: z.array(z.number()).optional(),
});

export const SkippedDetail = z.looseObject({ push: z.string(), reason: z.string() });

export const AttemptDetail = z.looseObject({
  push: z.string(),
  outboxId: z.number(),
  attempt: z.number(),
  status: z.number().nullable(),
  reason: z.string().nullable(),
  apnsId: z.string().optional(),
  result: z.string(),
  nextAttemptAt: z.string().nullable().optional(),
});

const isoOrNull = z.string().nullable();

export const PlannedDetail = z.looseObject({
  at: isoOrNull,
  rule: z.string(),
  /** The schedule's version and band that planned it; absent on plans from before there was one. */
  schedule: z.string().optional(),
  band: z.string().optional(),
  input: z
    .object({
      phase: z.enum(flightPhase.enumValues),
      times: z.record(z.string(), isoOrNull),
      now: z.string(),
      lastPolledAt: isoOrNull,
    })
    .optional(),
});

export const StartedDetail = z.looseObject({
  dueAt: isoOrNull,
  rule: z.string(),
  lateMs: z.number().nullable(),
});

export const FinishedDetail = z.looseObject({
  outcome: z.string(),
  code: z.string().optional(),
  costUsd: z.number(),
  calls: z.array(z.looseObject({ id: z.number(), costUsd: z.number() })),
});

export const CallDetail = z.looseObject({
  endpoint: z.string(),
  purpose: z.string().optional(),
  status: z.string(),
  pages: z.number(),
  costUsd: z.number(),
});

export const DeviceDetail = z.looseObject({
  notifications: z.boolean(),
  liveActivities: z.boolean(),
  apnsToken: z.string().nullable(),
  startToken: z.string().nullable(),
  /** Registrations from before `notify` existed had none: they were notified. */
  notify: z.boolean().default(true),
});

const NotifyDetail = z.looseObject({ notify: z.boolean() });

export const parse = <T>(schema: z.ZodType<T>, event: TrailEvent | undefined): T | undefined =>
  event === undefined ? undefined : schema.safeParse(event.detail).data;

export const finding = (
  name: string,
  severity: Severity,
  message: string,
  events: (TrailEvent | undefined)[],
): Finding => ({
  check: name,
  severity,
  message,
  eventIds: events.flatMap((event) => (event === undefined ? [] : [event.id])),
});

export const ofKind = (events: TrailEvent[], kind: string) =>
  events.filter((each) => each.kind === kind);
export const byId = (events: TrailEvent[]) => new Map(events.map((each) => [each.id, each]));
export const causedBy = (events: TrailEvent[], cause: TrailEvent) =>
  events.filter((each) => each.causeId === cause.id);
/** An activity's key: its device and its flight's leg. */
export const pair = (event: TrailEvent) => `${event.deviceId ?? ''}|${event.legId ?? ''}`;
export const seconds = (at: Date) => Math.floor(at.getTime() / 1000);

/** A time's name as the API (and a snapshot) has it: departure.actualOut. */
export const nameOf = (field: TimeField) =>
  `${/Out|Off/u.test(field) ? 'departure' : 'arrival'}.${field}`;

/** The 12 times of a snapshot, or of a record of ISO strings by field. */
export function timesOf(raw: Record<string, string | number | null>, named = true): Times {
  const times = emptyTimes();
  for (const field of TIME_FIELDS) {
    const each = raw[named ? nameOf(field) : field];
    times[field] = typeof each === 'string' ? new Date(each) : null;
  }
  return times;
}

/** The devices' switches and tokens at a point in the timeline, as each's last registration left them. */
export function devicesAt(events: TrailEvent[]) {
  // In order (the timeline is), so a device removed and registered again is known again.
  const changes = events.filter(
    (each) =>
      each.deviceId !== null &&
      (each.kind === 'device.registered' ||
        each.kind === 'device.removed' ||
        each.kind === 'device.notify'),
  );
  const before = (event: TrailEvent, at: Date, id: number) =>
    event.at < at || (event.at.getTime() === at.getTime() && event.id < id);
  return (at: Date, id: number) => {
    const known = new Map<string, z.infer<typeof DeviceDetail>>();
    for (const event of changes.filter((each) => before(each, at, id))) {
      const key = event.deviceId ?? '';
      if (event.kind === 'device.notify') {
        // setDeviceNotify: the switches stay as registered, `notify` changes.
        const had = known.get(key);
        const notify = parse(NotifyDetail, event)?.notify;
        if (had !== undefined && notify !== undefined) {
          known.set(key, { ...had, notify });
        }
        continue;
      }
      const detail = parse(DeviceDetail, event);
      if (event.kind === 'device.removed' || detail === undefined) {
        known.delete(event.deviceId ?? '');
      } else {
        known.set(event.deviceId ?? '', detail);
      }
    }
    return known;
  };
}
