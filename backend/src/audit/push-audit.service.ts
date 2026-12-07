import { Injectable } from '@nestjs/common';
import { z } from 'zod';

import type { DataSource } from '../data-source.js';
import { stateFrom } from '../push/activity.js';
import type { Push } from '../push/outbox.js';
import { prefixOf } from './events.js';
import { withScope } from './scope.js';
import { count } from './telemetry.js';
import { AuditTrail, type Writer } from './trail.service.js';

/** What a push decision is about. */
export interface About {
  dataSource: DataSource;
  legId: string;
  flightId?: string | null;
  deviceId?: string | null;
  /** The event that led to it: the ingest, the flight taken off, the token reported, the start. */
  cause: number | null;
}

const Payload = z.object({
  aps: z.looseObject({ alert: z.object({ title: z.string(), body: z.string() }).optional() }),
});

/** A payload's aps, as the outbox holds it. */
const apsOf = (payload: unknown) => Payload.safeParse(payload).data?.aps ?? {};

/** "EN_ROUTE, gate C93", from a Live Activity payload's content state. */
function shownIn(payload: unknown): string {
  const state = stateFrom(apsOf(payload)['content-state']);
  if (state === null) {
    return '?';
  }
  return `${state.phase}${state.departureGate === null ? '' : `, gate ${state.departureGate}`}`;
}

/**
 * The planner's and the starter's decisions in the audit trail, in the
 * transaction that made them: each push written to the outbox, as it will
 * be sent and why (the news, the changed fields, the priority, the
 * stale-date, what it superseded), and each decision not to send, with why.
 */
@Injectable()
export class PushAudit {
  constructor(private readonly trail: AuditTrail) {}

  /** `fn` with its own correlation id, unless it's already in one (a request, a poll). */
  within<T>(dataSource: DataSource, legId: string, fn: () => Promise<T>): Promise<T> {
    return withScope({ dataSource, legId }, fn);
  }

  /** A push written to the outbox (outboxId), as it will be sent, and why. */
  queued(
    tx: Writer,
    about: About,
    push: Push,
    outboxId: number | null,
    why: Record<string, unknown> & { summary?: string },
  ): Promise<number> {
    const { summary, ...reasons } = why;
    count('flights.pushes', { data_source: about.dataSource, kind: push.kind, outcome: 'queued' });
    return this.trail.record(
      {
        kind: 'push.queued',
        dataSource: about.dataSource,
        legId: about.legId,
        flightId: about.flightId ?? null,
        deviceId: push.device.id,
        outboxId,
        causeId: about.cause,
        summary:
          summary ??
          `Live Activity ${push.kind} (priority ${String(push.priority)}) to ${prefixOf(push.token) ?? ''}: ${shownIn(push.payload)}`,
        detail: {
          push: push.kind,
          outboxId,
          token: prefixOf(push.token),
          tokenKind: push.tokenKind,
          environment: push.device.environment,
          pushType: push.pushType,
          topic: push.topic,
          priority: push.priority,
          collapseId: push.collapseId ?? null,
          payload: push.payload,
          ...reasons,
        },
      },
      tx,
    );
  }

  /** A push decided against: which (alert, start, update, end, or any), to whom, and why. */
  async skipped(tx: Writer | undefined, about: About, push: string, reason: string, once = false) {
    const to = about.deviceId ?? '';
    const id = await this.trail.record(
      {
        kind: 'push.skipped',
        dataSource: about.dataSource,
        legId: about.legId,
        flightId: about.flightId ?? null,
        deviceId: about.deviceId ?? null,
        causeId: about.cause,
        summary: `No ${push === 'any' ? 'push' : push}${to === '' ? '' : ` to ${to.slice(0, 8)}`}: ${reason}`,
        detail: { push, reason },
        ...(once ? { onceKey: `skip:${push}:${about.legId}:${to}:${reason}` } : {}),
      },
      tx,
    );
    if (id !== 0) {
      count('flights.pushes', { data_source: about.dataSource, kind: push, outcome: 'skipped' });
    }
  }

  /** An activity ended by the backend (at the gate, cancelled, taken off): its id. */
  activityEnded(
    tx: Writer,
    about: About,
    end: { reason: string; dismissal: Date },
    token: string | null,
  ) {
    return this.trail.record(
      {
        kind: 'activity.ended',
        dataSource: about.dataSource,
        legId: about.legId,
        flightId: about.flightId ?? null,
        deviceId: about.deviceId ?? null,
        causeId: about.cause,
        summary: `Live Activity on ${(about.deviceId ?? '').slice(0, 8)} ended: ${end.reason}`,
        detail: { reason: end.reason, dismissal: end.dismissal, token: prefixOf(token) },
      },
      tx,
    );
  }

  /** A push-to-start written: the activity it starts, then the push, with how far off departure was. */
  async started(
    tx: Writer,
    about: About,
    start: { push: Push; outboxId: number | null; departs: Date | null; now: Date },
  ): Promise<void> {
    const token = prefixOf(start.push.token);
    const activity = await this.trail.record(
      {
        kind: 'activity.started',
        dataSource: about.dataSource,
        legId: about.legId,
        flightId: about.flightId ?? null,
        deviceId: about.deviceId ?? null,
        causeId: about.cause,
        summary: `Live Activity started by push on ${(about.deviceId ?? '').slice(0, 8)}`,
        detail: { by: 'push-to-start', token },
      },
      tx,
    );
    const { alert } = apsOf(start.push.payload);
    await this.queued(tx, { ...about, cause: activity }, start.push, start.outboxId, {
      summary: `Live Activity start to ${token ?? ''}: “${alert?.title ?? ''}: ${alert?.body ?? ''}”`,
      reason: 'in the start window',
      departs: start.departs,
      minutesToDeparture:
        start.departs === null
          ? null
          : Math.round((start.departs.getTime() - start.now.getTime()) / 60_000),
    });
  }
}
