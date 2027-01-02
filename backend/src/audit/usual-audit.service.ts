import { Injectable } from '@nestjs/common';

import type { DataSource } from '../data-source.js';
import { currentScope, withScope } from './scope.js';
import { AuditTrail, type Writer } from './trail.service.js';

/** What a look is about. */
interface Leg {
  dataSource: DataSource;
  legId: string;
  flightId: string;
}

/**
 * The usual terminals in the audit trail (flights/usual-terminal.service.ts):
 * the decision, once per saved leg, to look or not and why; and the look's
 * result with its calls and their cost, under one correlation id.
 */
@Injectable()
export class UsualAudit {
  constructor(private readonly trail: AuditTrail) {}

  /** `fn` as one look: its own correlation id, its calls recorded in it. */
  look<T>(leg: Leg, fn: () => Promise<T>): Promise<T> {
    return withScope(leg, fn);
  }

  /** Decided, in the transaction that writes the leg's row (and its job, if it looks). */
  decided(tx: Writer, leg: Leg, look: boolean, why: string): Promise<number> {
    return this.trail.record(
      {
        kind: 'usual.decided',
        ...leg,
        summary: look
          ? `Looking up the usual terminals (one call): ${why}`
          : `Not looking up the usual terminals: ${why}`,
        detail: { look, why },
      },
      tx,
    );
  }

  /** A look that failed (Graphile tries it again, 3 times in all): what it threw, and its calls. */
  async failed(leg: Leg, error: unknown): Promise<void> {
    const calls = currentScope()?.calls ?? [];
    const message = error instanceof Error ? error.message.slice(0, 300) : String(error);
    await this.trail.record({
      kind: 'usual.looked',
      ...leg,
      summary: `Usual terminals: the look failed (${message})`,
      detail: { error: message, calls },
    });
  }

  /** The look's result. */
  async looked(
    leg: Leg,
    result: {
      departure: string | null;
      arrival: string | null;
      departureRunway: string | null;
      arrivalRunway: string | null;
      legs: number;
    },
  ): Promise<void> {
    const calls = currentScope()?.calls ?? [];
    const costUsd = calls.reduce((sum, call) => sum + call.costUsd, 0);
    const found = [
      result.departure === null ? null : `departure ${result.departure}`,
      result.arrival === null ? null : `arrival ${result.arrival}`,
      result.departureRunway === null ? null : `takeoff runway ${result.departureRunway}`,
      result.arrivalRunway === null ? null : `landing runway ${result.arrivalRunway}`,
    ].filter((part) => part !== null);
    await this.trail.record({
      kind: 'usual.looked',
      ...leg,
      summary: `Usual terminals from ${String(result.legs)} recent leg(s): ${found.length === 0 ? 'none clear' : found.join(', ')} (${String(calls.length)} call(s), $${costUsd.toFixed(4)})`,
      detail: { ...result, calls, costUsd },
    });
  }
}
