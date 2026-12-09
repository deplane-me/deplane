import type { ApnsOutcome } from '@deplane/apns';
import { Injectable } from '@nestjs/common';

import type { DataSource } from '../data-source.js';
import type { devices, pushOutbox } from '../sourced/gate.js';
import { prefixOf } from './events.js';
import { withScope } from './scope.js';
import { count, inSpan, measure, observeOutbox } from './telemetry.js';
import { AuditTrail, type Writer } from './trail.service.js';

type OutboxRow = typeof pushOutbox.$inferSelect;
type DeviceRow = typeof devices.$inferSelect;

/** One try at sending an outbox row, as the worker made it. */
interface Attempt {
  queuedId: number | null;
  apnsId: string;
  attempts: number;
  durationMs: number;
  outcome: ApnsOutcome;
  /** What became of the row: sent, retry, dropped, failed. */
  result: string;
  nextAttemptAt: Date | null;
}

/** A device as the trail shows it: switches, environment, tokens as 8 characters. */
const shown = (device: DeviceRow): Record<string, string | boolean | null> => ({
  dataSource: device.dataSource,
  name: device.name,
  environment: device.environment,
  // The app its tokens are for; null for APNS_TOPIC's.
  topic: device.topic,
  apnsToken: prefixOf(device.apnsToken),
  startToken: prefixOf(device.startToken),
  notifications: device.notifications,
  liveActivities: device.liveActivities,
  notify: device.notify,
});

/** What differs between two registrations, tokens compared whole (a new one is a change). */
function changesOf(before: DeviceRow, after: DeviceRow): string[] {
  const whole = (device: DeviceRow): Record<string, string | boolean | null> => ({
    ...shown(device),
    apnsToken: device.apnsToken,
    startToken: device.startToken,
  });
  const was = whole(before);
  return Object.entries(whole(after))
    .filter(([key, value]) => was[key] !== value)
    .map(([key]) => key);
}

const onOff = (on: boolean) => (on ? 'on' : 'off');

/**
 * Delivery in the audit trail: each try at an outbox row (APNs' status and
 * reason, the apns-id it went with, what became of the row), tokens dropped,
 * the devices as the app registers them, the activities it reports, and the
 * test alert. A send runs in the correlation of the decision that queued it.
 */
@Injectable()
export class DeliveryAudit {
  constructor(private readonly trail: AuditTrail) {}

  /** `fn` (one send) in the correlation of the row's push.queued event, in a span; given that event's id. */
  async sending<T>(row: OutboxRow, fn: (queuedId: number | null) => Promise<T>): Promise<T> {
    const queued = await this.trail.queuedFor(row.dataSource, row.id);
    const scope = {
      dataSource: row.dataSource,
      legId: row.legId,
      flightId: queued?.flightId ?? null,
      ...(queued === undefined ? {} : { correlationId: queued.correlationId }),
    };
    const attributes = {
      'flights.data_source': row.dataSource,
      'flights.leg_id': row.legId ?? '',
      'flights.push.kind': row.kind,
      'flights.outbox_id': row.id,
      'flights.correlation_id': queued?.correlationId ?? '',
    };
    return withScope(scope, () =>
      inSpan('flights.push.send', attributes, () => fn(queued?.id ?? null)),
    );
  }

  /** One try: its id, the cause of a token dropped after it. */
  attempt(row: OutboxRow, attempt: Attempt): Promise<number> {
    const { outcome } = attempt;
    const reason = outcome.ok ? null : outcome.reason;
    count('flights.pushes', {
      data_source: row.dataSource,
      kind: row.kind,
      outcome: attempt.result,
    });
    measure('flights.apns.duration', attempt.durationMs, {
      kind: row.kind,
      status: String(outcome.status ?? 'none'),
    });
    return this.trail.record({
      kind: 'apns.attempt',
      dataSource: row.dataSource,
      legId: row.legId,
      deviceId: row.deviceId,
      causeId: attempt.queuedId,
      outboxId: row.id,
      summary: `APNs ${row.kind} to ${row.token.slice(0, 8)}, try ${String(attempt.attempts)}: ${String(outcome.status ?? 'no answer')}${reason === null || reason === '' ? '' : ` ${reason}`} → ${attempt.result}`,
      detail: {
        push: row.kind,
        outboxId: row.id,
        attempt: attempt.attempts,
        status: outcome.status,
        reason,
        apnsId: attempt.apnsId,
        collapseId: row.collapseId,
        priority: row.priority,
        token: row.token.slice(0, 8),
        tokenKind: row.tokenKind,
        environment: row.environment,
        durationMs: attempt.durationMs,
        result: attempt.result,
        nextAttemptAt: attempt.nextAttemptAt,
        queuedAt: row.createdAt,
      },
    });
  }

  async dropped(row: OutboxRow, attemptId: number, reason: string, alsoDropped: number[]) {
    await this.trail.record({
      kind: 'token.dropped',
      dataSource: row.dataSource,
      legId: row.legId,
      deviceId: row.deviceId,
      causeId: attemptId,
      outboxId: row.id,
      summary: `Dropped the ${row.tokenKind} token ${row.token.slice(0, 8)}: ${reason}`,
      detail: { tokenKind: row.tokenKind, token: row.token.slice(0, 8), reason, alsoDropped },
    });
  }

  /** The outbox's depth and age, as gauges (flights.outbox.*), read when metrics are collected. */
  observe(read: () => Promise<{ pending: number; oldestAgeS: number }>): void {
    observeOutbox(read);
  }

  /** A registration: the switches and tokens (8 characters), what changed, what moving data source cancelled. */
  async registered(row: DeviceRow, before: DeviceRow | undefined, cancelled: number[]) {
    const changed = before === undefined ? [] : changesOf(before, row);
    const what =
      before === undefined
        ? ', new'
        : changed.length === 0
          ? ', unchanged'
          : `; changed: ${changed.join(', ')}`;
    await this.trail.record({
      kind: 'device.registered',
      dataSource: row.dataSource,
      deviceId: row.id,
      causeId: null,
      summary: `${row.id.slice(0, 8)} registered (${row.environment}): notifications ${onOff(row.notifications)}${row.apnsToken === null ? ', no token' : ''}, Live Activities ${onOff(row.liveActivities)}${row.startToken === null ? ', no start token' : ''}${row.notify ? '' : ', silenced (notify off)'}${what}`,
      detail: {
        ...shown(row),
        new: before === undefined,
        changed,
        before: before === undefined ? null : shown(before),
        movedFrom:
          before !== undefined && before.dataSource !== row.dataSource ? before.dataSource : null,
        cancelled,
      },
    });
  }

  /**
   * Another key of the same user took the device over (the phone paired
   * again): which key had it, which has it now, and the key retired with it,
   * if any (its id and name, never the key). A retired key is also a
   * `pairing.revoked`, as revoking it by hand is, so the phones list hears.
   */
  async takenOver(
    row: DeviceRow,
    fromKeyId: string,
    toKeyId: string,
    retired: { keyId: string; name: string } | null,
  ): Promise<void> {
    await this.trail.record({
      kind: 'device.taken_over',
      dataSource: row.dataSource,
      deviceId: row.id,
      causeId: null,
      summary: `${row.id.slice(0, 8)} taken over by key ${toKeyId} from key ${fromKeyId}, the same user’s${retired === null ? '' : `; key ${retired.keyId} (“${retired.name}”) retired`}`,
      detail: { fromKeyId, toKeyId, retiredKeyId: retired?.keyId ?? null },
    });
    if (retired !== null) {
      await this.trail.record({
        kind: 'pairing.revoked',
        summary: `Paired device “${retired.name}” revoked: key ${retired.keyId}, paired again as key ${toKeyId}`,
        detail: {
          keyId: retired.keyId,
          name: retired.name,
          byKeyId: toKeyId,
          reason: 'paired_again',
          deviceId: row.id,
        },
      });
    }
  }

  /** setDeviceNotify changed whether this server sends the device anything; what turning it off cancelled. */
  async notify(row: DeviceRow, cancelled: number[]): Promise<void> {
    await this.trail.record({
      kind: 'device.notify',
      dataSource: row.dataSource,
      deviceId: row.id,
      causeId: null,
      summary: row.notify
        ? `${row.id.slice(0, 8)} notified again: this server sends it what its switches allow`
        : `${row.id.slice(0, 8)} silenced: this server sends it nothing (another server notifies it)${cancelled.length === 0 ? '' : `; cancelled ${String(cancelled.length)} waiting`}`,
      detail: { notify: row.notify, cancelled },
    });
  }

  async removed(dataSource: DataSource, deviceId: string): Promise<void> {
    await this.trail.record({
      kind: 'device.removed',
      dataSource,
      deviceId,
      causeId: null,
      summary: `${deviceId.slice(0, 8)} removed: it gets nothing more`,
    });
  }

  /** The app reported an activity's update token: its id, the cause of bringing it up to date. */
  activityRegistered(
    about: { dataSource: DataSource; legId: string; flightId: string; deviceId: string },
    token: string,
    had: { token: string | null; endedAt: Date | null; endReason: string | null } | undefined,
  ): Promise<number> {
    const reopened = had !== undefined && had.endedAt !== null;
    return this.trail.record({
      kind: 'activity.registered',
      ...about,
      causeId: null,
      summary: `${about.deviceId.slice(0, 8)} reported a Live Activity token ${token.slice(0, 8)}${reopened ? ` (it had ended: ${had.endReason ?? '?'}; open again)` : ''}`,
      detail: {
        token: prefixOf(token),
        startedBy: had === undefined ? 'the app' : 'push-to-start, or the app earlier',
        previousToken: prefixOf(had?.token),
        reopened,
        previousEnd: had?.endReason ?? null,
      },
    });
  }

  /** The phone ended an activity, in the transaction that recorded it; what was cancelled with it. */
  async activityEnded(
    tx: Writer,
    about: { dataSource: DataSource; legId: string; flightId: string; deviceId: string },
    cancelled: number[],
  ): Promise<void> {
    await this.trail.record(
      {
        kind: 'activity.ended',
        ...about,
        causeId: null,
        summary: `Live Activity on ${about.deviceId.slice(0, 8)} ended: phone (nothing more goes to it, none starts again)`,
        detail: { reason: 'phone', cancelled },
      },
      tx,
    );
  }

  /** sendTestNotification's alert, past the outbox. */
  async test(
    dataSource: DataSource,
    deviceId: string,
    token: string,
    outcome: ApnsOutcome,
    apnsId: string,
  ) {
    await this.trail.record({
      kind: 'push.test',
      dataSource,
      deviceId,
      causeId: null,
      summary: `Test alert to ${token.slice(0, 8)}: ${String(outcome.status ?? 'no answer')}${outcome.ok ? '' : ` ${outcome.reason}`}`,
      detail: {
        token: token.slice(0, 8),
        status: outcome.status,
        reason: outcome.ok ? null : outcome.reason,
        apnsId,
        dropped: !outcome.ok && outcome.gone,
      },
    });
  }
}
