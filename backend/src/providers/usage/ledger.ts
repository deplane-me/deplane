import { Inject, Injectable, Logger } from '@nestjs/common';
import { and, eq, gte, sql, sum } from 'drizzle-orm';

import { CallAudit } from '../../audit/call-audit.service.js';
import { Clock } from '../../clock.js';
import { Database } from '../../core/database/index.js';
import { FlightsError, isProviderFailure } from '../../errors.js';
import { type Executor, memberOver, providerCalls, sourced } from '../../sourced/gate.js';
import { type CallContext, isPreview, type ProviderName, type DataSource } from '../provider.js';
import {
  allows,
  BUDGET,
  type BudgetConfig,
  DAY_MS,
  monthStart,
  REFUSAL_MESSAGES,
  shortWindowRefusal,
  type SpendWindow,
  waitFor,
} from './budget.js';
import { type Endpoint, priceOf } from './prices.js';

export interface CallResult<T> {
  value: T;
  /** Result sets the provider counted (its num_pages); 0 when it found nothing to bill. */
  pages: number;
  httpStatus?: number;
  /** The answer as it came, before parsing: the audit trail keeps a tracked flight's. */
  body?: unknown;
}

export interface CallSpec {
  provider: ProviderName;
  endpoint: Endpoint;
  maxPages: number;
  context: CallContext;
  /** What it asks about, for the audit trail: public codes only. */
  about?: CallAbout;
}

/** A flight's ident (UAL60, a registration, the provider's id) or an airport's ICAO code. */
export interface CallAbout {
  ident?: string;
  airportIcao?: string;
}

/** What a provider needs of the ledger: to make each call through it (one data source's: Ledger.for). */
export interface CallLedger {
  call<T>(spec: CallSpec, send: () => Promise<CallResult<T>>): Promise<T>;
}

/** A call, in the data source it's for. */
interface SourcedCall extends CallSpec {
  dataSource: DataSource;
}

/** A transaction on the app's database, as `db.transaction` hands it over. */
type Tx = Parameters<Parameters<Database['db']['transaction']>[0]>[0];

// How long an interactive request waits for the rate limit (the poller's is longer).
const INTERACTIVE_WAIT_MS = 4000;

/**
 * Every provider call goes through `call`: it checks the month's budget for
 * the call's purpose and the hourly and daily caps, waits for the per-minute
 * limit, records the call as pending at the most it could cost, makes it, and
 * settles the record with what it really cost. Every limit is read from
 * provider_calls, so they hold across pods and restarts.
 *
 * Each data source has its own (`for`): its calls recorded under it, its limits
 * counted from its own calls only. A preview data source's calls (the fake's) are
 * recorded free and pass no budget or rate limit, so the preview neither spends
 * nor is stopped, and never counts against live's caps.
 */
@Injectable()
export class Ledger {
  private readonly logger = new Logger(Ledger.name);

  constructor(
    private readonly database: Database,
    private readonly clock: Clock,
    @Inject(BUDGET) private readonly budget: BudgetConfig,
    private readonly audits: CallAudit,
  ) {}

  /** The ledger one data source's provider calls through. */
  for(dataSource: DataSource): CallLedger {
    return { call: (spec, send) => this.call({ ...spec, dataSource }, send) };
  }

  private async call<T>(spec: SourcedCall, send: () => Promise<CallResult<T>>): Promise<T> {
    const free = isPreview(spec.dataSource);
    const id = await (
      free ? this.record(spec, 0, this.clock.at(spec.dataSource)) : this.reserve(spec)
    ).catch(async (error: unknown) => {
      // Refused before it went out: no row of its own, so the audit trail says why.
      await this.audits.refused(spec, error);
      throw error;
    });
    const sent = { spec, id, startedAt: performance.now() };
    try {
      const result = await send();
      await this.settle(
        sent,
        {
          status: 'ok',
          pages: result.pages,
          costUsd: free ? 0 : priceOf(spec.endpoint, result.pages),
          httpStatus: result.httpStatus ?? 200,
        },
        result.body,
      );
      return result.value;
    } catch (error) {
      throw await this.failed(sent, error);
    }
  }

  /**
   * Checks the budgets and the rate limit, and records the call as pending.
   * The checks and the insert are one transaction holding an advisory lock
   * on the provider, so two calls (on any pod) can't both pass a check
   * before either is recorded. A wait for the rate limit happens outside it,
   * then everything is checked again.
   */
  private async reserve(spec: SourcedCall): Promise<number> {
    const maxWaitMs = spec.context.maxWaitMs ?? INTERACTIVE_WAIT_MS;
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const outcome = await this.tryReserve(spec);
      if (outcome.id !== undefined) {
        return outcome.id;
      }
      // The rate limit's wait is in the data source's time; the timer runs on the real clock.
      const later = this.clock.at(spec.dataSource).getTime() + outcome.waitMs;
      const due = this.clock.realAt(spec.dataSource, new Date(later));
      const waitMs = due.getTime() - this.clock.now().getTime();
      if (waitMs > maxWaitMs) {
        break;
      }
      await new Promise((resolve) => {
        setTimeout(resolve, waitMs);
      });
    }
    throw new FlightsError('RATE_LIMITED', REFUSAL_MESSAGES.rateLimited);
  }

  /** One locked try: the call recorded (its id), or how long the rate limit wants. */
  private tryReserve(spec: SourcedCall): Promise<{ id?: number; waitMs: number }> {
    const estimate = priceOf(spec.endpoint, spec.maxPages);
    return this.database.db.transaction(async (tx) => {
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtext(${`provider_calls:${spec.dataSource}:${spec.provider}`}))`,
      );
      const now = this.clock.at(spec.dataSource);
      const waitMs = await this.check(tx, spec, estimate, now);
      if (waitMs > 0) {
        return { waitMs };
      }
      return { id: await this.record(spec, estimate, now, tx), waitMs: 0 };
    });
  }

  /** The call's row, pending at `costUsd` until it's settled. */
  private async record(
    spec: SourcedCall,
    costUsd: number,
    now: Date,
    db: Executor = this.database.db,
  ): Promise<number> {
    const [row] = await sourced(db, spec.dataSource)
      .insert(providerCalls)
      .values({
        provider: spec.provider,
        endpoint: spec.endpoint,
        purpose: spec.context.purpose,
        legId: spec.context.legId ?? null,
        apiKeyId: this.audits.keyId(),
        status: 'pending',
        pages: spec.maxPages,
        costUsd,
        calledAt: now,
      })
      .returning({ id: providerCalls.id });
    return row?.id ?? 0;
  }

  /**
   * The budgets, inside the locked transaction: throws BUDGET_EXHAUSTED when
   * the month's, the day's or the hour's refuses the call, else says how long
   * the rate limit wants (0: it may go now).
   */
  private async check(tx: Tx, spec: SourcedCall, estimate: number, now: Date): Promise<number> {
    const { provider, context } = spec;
    const mine = sourced(tx, spec.dataSource);
    const [month] = await mine
      .select({ spent: sum(providerCalls.costUsd).mapWith(Number) })
      .from(providerCalls)
      .where(
        and(eq(providerCalls.provider, provider), gte(providerCalls.calledAt, monthStart(now))),
      );
    // A free call (/account/usage) passes every cap: only the per-minute limit holds it.
    if (estimate > 0 && !allows(month?.spent ?? 0, estimate, context.purpose, this.budget)) {
      throw this.exhausted(context.purpose === 'track');
    }
    // A member's own share (docs/api.md, "A member's budget").
    const call = { keyId: this.audits.keyId(), estimate, now };
    if (estimate > 0 && (await memberOver(tx, spec.dataSource, call, this.budget))) {
      throw new FlightsError('BUDGET_EXHAUSTED', REFUSAL_MESSAGES.member);
    }
    // The last day's calls: the hourly and daily caps, and the last minute's result sets.
    const lastDay = await mine
      .select({
        at: providerCalls.calledAt,
        pages: providerCalls.pages,
        costUsd: providerCalls.costUsd,
      })
      .from(providerCalls)
      .where(
        and(
          eq(providerCalls.provider, provider),
          gte(providerCalls.calledAt, new Date(now.getTime() - DAY_MS)),
        ),
      );
    const refusal =
      estimate > 0 ? shortWindowRefusal(lastDay, estimate, this.budget, now) : undefined;
    if (refusal !== undefined) {
      throw this.windowSpent(refusal.window, refusal.retryInMs);
    }
    return waitFor(lastDay, spec.maxPages, this.budget.perMinute, now);
  }

  /** Settles the call's row with what it cost, and puts it in the audit trail. */
  private async settle(
    sent: { spec: SourcedCall; id: number; startedAt: number },
    outcome: Pick<
      typeof providerCalls.$inferInsert,
      'status' | 'pages' | 'costUsd' | 'httpStatus' | 'error'
    >,
    body?: unknown,
  ): Promise<void> {
    await sourced(this.database.db, sent.spec.dataSource)
      .update(providerCalls)
      .set({ ...outcome, finishedAt: this.clock.at(sent.spec.dataSource) })
      .where(eq(providerCalls.id, sent.id));
    await this.audits.settled(
      sent.spec,
      sent.id,
      outcome,
      performance.now() - sent.startedAt,
      body,
    );
  }

  /** Records a failed call (unbilled: it returned no result sets) and says what to throw. */
  private async failed(
    sent: { spec: SourcedCall; id: number; startedAt: number },
    error: unknown,
  ): Promise<Error> {
    const { spec } = sent;
    const status = isProviderFailure(error) ? error.status : null;
    await this.settle(sent, {
      status: 'error',
      pages: 0,
      costUsd: 0,
      httpStatus: status,
      error: error instanceof Error ? error.message.slice(0, 500) : String(error),
    });
    if (status === 429) {
      return new FlightsError(
        'RATE_LIMITED',
        'The flight data provider is busy for a moment. Try again shortly.',
      );
    }
    if (error instanceof FlightsError) {
      return error;
    }
    this.logger.warn(`${spec.provider} ${spec.endpoint} failed: ${String(error)}`);
    return new FlightsError(
      'PROVIDER_UNAVAILABLE',
      'The flight data provider isn’t answering right now. Showing what’s stored.',
    );
  }

  private exhausted(tracking: boolean): FlightsError {
    return new FlightsError(
      'BUDGET_EXHAUSTED',
      tracking ? REFUSAL_MESSAGES.month : REFUSAL_MESSAGES.searchShare,
    );
  }

  /** An hourly or daily cap reached: BUDGET_EXHAUSTED too, saying which and when to try again. */
  private windowSpent(window: SpendWindow, retryInMs: number): FlightsError {
    return new FlightsError(
      'BUDGET_EXHAUSTED',
      window === 'hour' ? REFUSAL_MESSAGES.hour : REFUSAL_MESSAGES.day,
      retryInMs,
    );
  }
}
