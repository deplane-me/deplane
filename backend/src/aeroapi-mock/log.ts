import { Injectable } from '@nestjs/common';
import { and, asc, desc, eq } from 'drizzle-orm';

import { Database } from '../core/database/index.js';
import { mockRequests, mockServed, mockTransitions } from './aeroapi-mock.table.js';
import { allowedTransition } from './invariants.js';
import { iso } from './time.js';

// What the mock answered, on its own schema (aeroapi-mock.table.ts): every
// record served, the transitions between answers, and the request log. Times
// go in as ms and come out as instants.

export interface Served {
  record: string;
  now: string;
  servedAt: string;
  status: string;
}

export interface Transition {
  faFlightId: string;
  record: string;
  now: string;
  previousNow: string;
  from: string;
  to: string;
  rewound: boolean;
  allowed: boolean;
}

export interface RequestLog {
  at: string;
  now: string;
  path: string;
  query: Record<string, string>;
  status: number;
  resultSets: number;
  faFlightIds: string[];
}

const date = (ms: number) => new Date(ms);

/** The mock's logs, in the aeroapi_mock schema. */
@Injectable()
export class MockLog {
  constructor(private readonly database: Database) {}

  private get db() {
    return this.database.db;
  }

  // What was served, and the transitions between answers.

  async recordServed(
    faFlightId: string,
    record: string,
    now: number,
    status: string,
    body: unknown,
  ): Promise<void> {
    await this.db.transaction(async (tx) => {
      const [previous] = await tx
        .select({ now: mockServed.now, status: mockServed.status })
        .from(mockServed)
        .where(and(eq(mockServed.faFlightId, faFlightId), eq(mockServed.record, record)))
        .orderBy(desc(mockServed.id))
        .limit(1);
      await tx
        .insert(mockServed)
        .values({ faFlightId, record, now: date(now), servedAt: new Date(), status, body });
      if (previous === undefined || previous.status === status) {
        return;
      }
      const rewound = now < previous.now.getTime();
      await tx.insert(mockTransitions).values({
        faFlightId,
        record,
        now: date(now),
        previousNow: previous.now,
        fromStatus: previous.status,
        toStatus: status,
        rewound,
        allowed: rewound || allowedTransition(previous.status, status),
      });
    });
  }

  async served(faFlightId: string, limit = 200): Promise<Served[]> {
    const rows = await this.db
      .select()
      .from(mockServed)
      .where(eq(mockServed.faFlightId, faFlightId))
      .orderBy(desc(mockServed.id))
      .limit(limit);
    return rows.toReversed().map((row) => ({
      record: row.record,
      now: iso(row.now),
      servedAt: iso(row.servedAt),
      status: row.status,
    }));
  }

  async transitions(faFlightId?: string): Promise<Transition[]> {
    const rows = await this.db
      .select()
      .from(mockTransitions)
      .where(faFlightId === undefined ? undefined : eq(mockTransitions.faFlightId, faFlightId))
      .orderBy(asc(mockTransitions.id));
    return rows.map((row) => ({
      faFlightId: row.faFlightId,
      record: row.record,
      now: iso(row.now),
      previousNow: iso(row.previousNow),
      from: row.fromStatus,
      to: row.toStatus,
      rewound: row.rewound,
      allowed: row.allowed,
    }));
  }

  // The request log.

  async logRequest(entry: Omit<RequestLog, 'at' | 'now'> & { now: number }): Promise<void> {
    // A plain object: Express's query has no prototype, which Drizzle can't take as JSON.
    await this.db
      .insert(mockRequests)
      .values({ ...entry, query: { ...entry.query }, at: new Date(), now: date(entry.now) });
  }

  async requests(limit = 100): Promise<RequestLog[]> {
    const rows = await this.db
      .select()
      .from(mockRequests)
      .orderBy(desc(mockRequests.id))
      .limit(limit);
    return rows.toReversed().map((row) => ({
      at: iso(row.at),
      now: iso(row.now),
      path: row.path,
      query: row.query,
      status: row.status,
      resultSets: row.resultSets,
      faFlightIds: row.faFlightIds,
    }));
  }
}
