import { Injectable } from '@nestjs/common';

import { isPreview, type DataSource } from '../data-source.js';
import { FlightsError } from '../errors.js';
import { boundedBody } from './events.js';
import { currentScope } from './scope.js';
import { count, measure } from './telemetry.js';
import { AuditTrail } from './trail.service.js';

/** A provider call as the ledger makes it (providers/usage/ledger.ts). */
interface Call {
  dataSource: DataSource;
  provider: string;
  endpoint: string;
  maxPages: number;
  context: { purpose: string; legId?: string | null };
  /** The flight's ident or the airport's ICAO code it asked about. */
  about?: { ident?: string; airportIcao?: string };
}

/** How the ledger settled it. */
interface Settled {
  status: string;
  pages: number;
  costUsd?: number;
  httpStatus?: number | null;
  error?: string | null;
}

// The answers the trail keeps, for a call about a tracked leg: the flight
// data itself, not positions, airports' delays or reference lookups.
const KEEPS_BODY = new Set(['/flights/{ident}', '/schedules/{date_start}/{date_end}']);

/**
 * The ledger's calls in the audit trail and the metrics: each settled call
 * (what it cost, how long it took, the answer's body for a tracked flight,
 * bounded), and each one the budget or the rate limit refused before it went
 * out. The ledger's own row (provider_calls) is linked by id, not copied.
 */
@Injectable()
export class CallAudit {
  constructor(private readonly trail: AuditTrail) {}

  /** The API key a call is made for (scope.ts): a keyed GraphQL request's id, else null. */
  keyId(): string | null {
    return currentScope()?.apiKeyId ?? null;
  }

  /** The same, and whether the call finds a flight being added (scope.ts, addingFlight). */
  caller(): { keyId: string | null; adding: boolean } {
    return { keyId: this.keyId(), adding: currentScope()?.adding === true };
  }

  async settled(call: Call, id: number, outcome: Settled, durationMs: number, body?: unknown) {
    const legId = call.context.legId ?? null;
    const costUsd = outcome.costUsd ?? 0;
    const kept = legId !== null && KEEPS_BODY.has(call.endpoint) && body !== undefined;
    const ms = Math.round(durationMs);
    const error = outcome.error ?? null;
    const subject = call.about?.ident ?? call.about?.airportIcao;
    const eventId = await this.trail.record({
      kind: 'provider.call',
      dataSource: call.dataSource,
      legId,
      callId: id,
      summary: `${call.provider} ${call.endpoint}${subject === undefined ? '' : ` ${subject}`} (${call.context.purpose}): ${outcome.status} ${String(outcome.httpStatus ?? 'no answer')}, ${String(outcome.pages)} result set(s), $${costUsd.toFixed(4)}, ${String(ms)} ms${error === null ? '' : `: ${error.slice(0, 120)}`}`,
      detail: {
        callId: id,
        provider: call.provider,
        endpoint: call.endpoint,
        purpose: call.context.purpose,
        ...call.about,
        status: outcome.status,
        httpStatus: outcome.httpStatus ?? null,
        pages: outcome.pages,
        maxPages: call.maxPages,
        costUsd,
        free: isPreview(call.dataSource),
        durationMs: ms,
        error,
        ...(kept ? { body: boundedBody(body) } : {}),
      },
    });
    const { endpoint, status } = { endpoint: call.endpoint, status: outcome.status };
    currentScope()?.calls.push({ id, eventId, endpoint, status, costUsd });
    const attributes = { data_source: call.dataSource, provider: call.provider, endpoint, status };
    count('flights.provider.calls', attributes);
    count('flights.provider.cost', attributes, costUsd);
    measure('flights.provider.duration', ms, attributes);
  }

  /** A call refused before it went out: no ledger row, so the trail says why. */
  async refused(call: Call, error: unknown): Promise<void> {
    const code = error instanceof FlightsError ? error.code : 'ERROR';
    const retryInMs = error instanceof FlightsError ? (error.retryInMs ?? null) : null;
    await this.trail.record({
      kind: 'provider.refused',
      dataSource: call.dataSource,
      legId: call.context.legId ?? null,
      summary: `${call.provider} ${call.endpoint} (${call.context.purpose}) refused: ${code}`,
      detail: {
        provider: call.provider,
        endpoint: call.endpoint,
        purpose: call.context.purpose,
        ...call.about,
        code,
        message: error instanceof Error ? error.message : String(error),
        retryInMs,
      },
    });
    count('flights.provider.refusals', {
      data_source: call.dataSource,
      provider: call.provider,
      code,
    });
  }
}
