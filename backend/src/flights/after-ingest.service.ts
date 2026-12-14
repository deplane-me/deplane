import { Injectable } from '@nestjs/common';

import { type EndChange, MatchCounter } from '../airport-layouts/match-counter.service.js';
import { type Ingested, IngestAudit } from '../audit/ingest-audit.service.js';
import type { Tx } from '../push/outbox.js';
import { PushPlanner } from '../push/planner.service.js';
import type { Source } from './ingest.service.js';
import type { Placed } from './placement.service.js';

// The ingests whose caller plans the leg's next poll once they're written: a
// poll of it (leg-poller.service.ts), and a read taking a stored search's
// live record (flights.service.ts). An inbound plane's or a tail's legs
// aren't replanned by the poll that fetched them.
const REPLANNED = new Set<string>(['poll', 'search'] satisfies Source[]);

/** Where a state has it landing: the diversion airport, else the planned one. */
const landsAt = (row: { actualDestIcao: string | null; plannedDestIcao: string }) =>
  row.actualDestIcao ?? row.plannedDestIcao;

/** Each end's airport, gate and terminal, before the ingest (if the leg was stored) and after. */
function endsOf(ingest: Ingested): EndChange[] {
  const { state, next, placed } = ingest;
  const origin = placed.key.originIcao;
  return [
    {
      before:
        state === undefined
          ? undefined
          : { airport: origin, gate: state.depGate, terminal: state.depTerminal },
      after: { airport: origin, gate: next.depGate, terminal: next.depTerminal },
    },
    {
      before:
        state === undefined
          ? undefined
          : { airport: landsAt(state), gate: state.arrGate, terminal: state.arrTerminal },
      after: { airport: landsAt(next), gate: next.arrGate, terminal: next.arrTerminal },
    },
  ];
}

/**
 * What follows an observation written (ingest.service.ts), in its
 * transaction: the ingest in the audit trail, then the alert and Live
 * Activity pushes it makes, each naming the ingest as its cause.
 */
@Injectable()
export class AfterIngest {
  constructor(
    private readonly audit: IngestAudit,
    private readonly pushes: PushPlanner,
    private readonly matches: MatchCounter,
  ) {}

  /** `fn`, the ingest, in a span of its own. */
  span<T>(placed: Placed, source: string, fn: () => Promise<T>): Promise<T> {
    return this.audit.span(placed, source, fn);
  }

  async written(tx: Tx, ingest: Ingested): Promise<void> {
    const cause = await this.audit.written(tx, ingest);
    // A gate or terminal new or changed: how it fares on its airport's layout, counted.
    await this.matches.afterIngest(tx, ingest.placed.dataSource, endsOf(ingest));
    // A leg seen for the first time has nothing to tell: no pushes.
    if (ingest.state !== undefined) {
      const replanned = REPLANNED.has(ingest.source);
      await this.pushes.afterWrite(tx, ingest.placed.dataSource, ingest.legId, ingest.changes, {
        cause,
        replanned,
      });
    }
  }
}
