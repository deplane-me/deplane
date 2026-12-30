import { Injectable } from '@nestjs/common';

import type { DataSource } from '../data-source.js';
import { FlightsError } from '../errors.js';
import { currentScope, withScope } from './scope.js';
import { count, inSpan, measure } from './telemetry.js';
import { AuditTrail, type Writer } from './trail.service.js';

/** When a claimed poll was due and the rule that set it (TrackingService.claim). */
export interface Due {
  dueAt: Date | null;
  reason: string;
}

/** What a poll is about. */
interface Leg {
  dataSource: DataSource;
  legId: string;
  flightId: string;
}

/** A plan as tracking.service.ts makes it, with what it was worked out from. */
interface Plan {
  at: Date | null;
  reason: string;
  /** The schedule's version and the band in it that planned this (poll-schedule.ts). */
  schedule: string;
  band: string;
  previousAt: Date | null;
  previousRule: string;
  polls: number;
  input: Record<string, unknown> & { now: Date };
}

/** How a poll ended, from what it threw (or nothing). */
function outcomeOf(error: unknown, found: boolean) {
  if (error === undefined) {
    return { outcome: found ? 'ok' : 'not found' };
  }
  const code = error instanceof FlightsError ? error.code : undefined;
  const refused = code === 'BUDGET_EXHAUSTED' || code === 'RATE_LIMITED';
  return {
    outcome: refused ? 'refused' : code === undefined ? 'error' : 'failed',
    code: code ?? 'ERROR',
    message: error instanceof Error ? error.message.slice(0, 300) : JSON.stringify(error),
  };
}

const inMinutes = (at: Date, from: Date) =>
  String(Math.round((at.getTime() - from.getTime()) / 60_000));

/**
 * Polling in the audit trail: a poll's start (when it was due, by which
 * rule, how late), its end (how it went, its calls and their cost), each
 * plan for the next one with the inputs it came from, saving and taking off.
 * A poll's events share one correlation id and one span (flights.poll).
 */
@Injectable()
export class PollAudit {
  constructor(private readonly trail: AuditTrail) {}

  /** `fn` as one poll of a leg: its own correlation id and span. */
  poll<T>(leg: Leg, fn: () => Promise<T>): Promise<T> {
    return withScope(leg, () =>
      inSpan(
        'flights.poll',
        {
          'flights.data_source': leg.dataSource,
          'flights.leg_id': leg.legId,
          'flights.flight_id': leg.flightId,
          'flights.correlation_id': currentScope()?.correlationId ?? '',
        },
        fn,
      ),
    );
  }

  /** `fn` in a span of its own (flights.plan …), in whatever scope it's called from. */
  span<T>(name: string, attributes: Record<string, string>, fn: () => Promise<T>): Promise<T> {
    return inSpan(name, attributes, fn);
  }

  async skipped(dataSource: DataSource, legId: string, due: Due): Promise<void> {
    await this.trail.record({
      kind: 'poll.skipped',
      dataSource,
      legId,
      summary: 'Claimed, but nothing is stored to poll: skipped',
      detail: { dueAt: due.dueAt, rule: due.reason },
    });
  }

  /** The poll begins; later events in it name this one as their cause. */
  async started(leg: Leg, due: Due, now: Date, state: Record<string, unknown>): Promise<void> {
    const lateMs = due.dueAt === null ? null : now.getTime() - due.dueAt.getTime();
    const id = await this.trail.record({
      kind: 'poll.started',
      dataSource: leg.dataSource,
      legId: leg.legId,
      summary: `Poll (${String(state.phase)})${due.dueAt === null ? '' : `, due ${due.dueAt.toISOString()}, ${String(Math.round((lateMs ?? 0) / 1000))} s late`}: ${due.reason}`,
      detail: { dueAt: due.dueAt, rule: due.reason, lateMs, ...state },
    });
    const scope = currentScope();
    if (scope !== undefined) {
      scope.rootEventId = id;
    }
    if (lateMs !== null) {
      measure('flights.poll.lateness', lateMs / 1000, { data_source: leg.dataSource });
    }
  }

  /** It's over: found or not, or what it threw, and how long the backoff after it is. */
  async finished(leg: Leg, result: { found?: boolean; error?: unknown; backoffMs?: number }) {
    const outcome = outcomeOf(result.error, result.found ?? false);
    const calls = currentScope()?.calls ?? [];
    const costUsd = calls.reduce((sum, call) => sum + call.costUsd, 0);
    await this.trail.record({
      kind: 'poll.finished',
      dataSource: leg.dataSource,
      legId: leg.legId,
      summary: `Poll ${outcome.outcome}${outcome.code === undefined ? '' : ` (${outcome.code})`}: ${String(calls.length)} call(s), $${costUsd.toFixed(4)}`,
      detail: { ...outcome, backoffMs: result.backoffMs ?? null, calls, costUsd },
    });
    count('flights.polls', { data_source: leg.dataSource, outcome: outcome.outcome });
  }

  async planned(leg: Leg, plan: Plan): Promise<void> {
    const { at, reason } = plan;
    await this.trail.record({
      kind: 'poll.planned',
      dataSource: leg.dataSource,
      legId: leg.legId,
      flightId: leg.flightId,
      summary:
        at === null
          ? `Polling stops: ${reason}`
          : `Next poll ${at.toISOString()} (in ${inMinutes(at, plan.input.now)} min): ${reason}`,
      detail: {
        at,
        rule: reason,
        schedule: plan.schedule,
        band: plan.band,
        previousAt: plan.previousAt,
        previousRule: plan.previousRule,
        polls: plan.polls,
        input: plan.input,
      },
    });
  }

  async putOff(dataSource: DataSource, legId: string, at: Date, ms: number, reason: string) {
    await this.trail.record({
      kind: 'poll.planned',
      dataSource,
      legId,
      summary: `Next poll ${at.toISOString()} (put off ${String(Math.round(ms / 60_000))} min): ${reason}`,
      detail: { at, rule: reason, putOffMs: ms },
    });
  }

  /** Saved, in the transaction that saved it: its id, the cause of what the save pushes. */
  saved(tx: Writer, leg: Leg, seededOn: string | null): Promise<number> {
    return this.trail.record(
      {
        kind: 'flight.saved',
        ...leg,
        summary: seededOn === null ? 'Saved' : `Saved by the preview’s seed for ${seededOn}`,
        detail: { seededOn },
      },
      tx,
    );
  }

  /** Followed by a user (a friend's flight shared with them), in the transaction that made the follow. */
  followed(tx: Writer, leg: Leg): Promise<number> {
    return this.trail.record(
      {
        kind: 'flight.saved',
        ...leg,
        summary: 'Followed: a friend’s flight, shared with a user',
        detail: { followed: true },
      },
      tx,
    );
  }

  /** Taken off by one user while others still have it saved, in the transaction that took it off: its id. */
  unsaved(tx: Writer, leg: Leg): Promise<number> {
    return this.trail.record(
      {
        kind: 'flight.unsaved',
        ...leg,
        summary: 'Taken off by one of its users: still saved by another, so still polled',
      },
      tx,
    );
  }

  /** Taken off, in the transaction that took it off: its id, the cause of its activities' ends. */
  removed(tx: Writer, leg: Leg): Promise<number> {
    return this.trail.record(
      {
        kind: 'flight.removed',
        ...leg,
        summary: 'Taken off: polling stops, its Live Activities end',
      },
      tx,
    );
  }
}
