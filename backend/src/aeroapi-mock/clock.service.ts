import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';

import { Clock, type Warp } from '../clock.js';
import { Database } from '../core/database/index.js';
import { isSandbox, MOCK, type DataSource } from '../data-source.js';
import { rescheduleDataSource } from '../jobs/jobs.js';
import { underTest } from '../providers/aeroapi/guard.js';
import { emptyDataSource, type Executor, mockClock, ownClocks, sourced } from '../sourced/gate.js';
import { BadRequest } from './flights.js';
import { MockStore } from './store.js';

// The mock data source's time-lapse (README.md beside this, "The clock"): its own
// clock, which can run faster than real time or jump ahead, so a whole
// flight (saved, its Live Activity, alerts, updates, the gate) plays out in
// minutes. Everything the backend does for the mock data source reads it
// (Clock.at(MOCK)): the mock's answers, the polls and their plan, pushes,
// spend, the audit trail. Kept in aeroapi_mock.clock, so every pod and a
// restart see the same; each pod reads it again every few seconds.
//
// A Preview Server's sandbox (`preview:<device>`) has a clock of its own the
// same way, set by the same mutations from that device
// (preview/controls.service.ts), a row of its own in the same table; every
// data source's is loaded.
//
// Only forward: the backend has stored and pushed what it saw, so the
// data source's time going back would contradict it. Reset starts the data source again.

/** The most the mock data source's clock runs: 600×, ten hours a minute. */
const MOST_SPEED = 600;
/** The most a sandbox's runs: 60×, an hour a minute (its polls are many, and anyone can make one). */
const MOST_SANDBOX_SPEED = 60;
const REFRESH_MS = 5000;
/** The tables of the app's that hold no flight data, kept on a reset: the phones. */
const KEPT_ON_RESET = new Set(['devices']);

export interface MockClockState {
  /** The data source's time now. */
  now: Date;
  /** How fast it runs: 1 is real time, 0 paused. */
  speed: number;
  /** Whether it's on a clock of its own (sped up, paused or jumped), not the real one. */
  ownTime: boolean;
  /** The real time now. */
  realNow: Date;
  /** The warp: from anchorReal its time was anchorWorld. Null on the real clock. */
  anchorReal: Date | null;
  anchorWorld: Date | null;
}

export interface ClockChange {
  /** 0 to 600 (a sandbox's, 60); unchanged when not given. */
  speed?: number | null;
  /** Jump to this instant (only forward). */
  jumpTo?: Date | null;
  /** Jump this many minutes ahead. */
  jumpMinutes?: number | null;
}

/** Where a change would take the clock: its new time, or BadRequest. */
function targetOf(change: ClockChange, now: number, sandbox: boolean): number {
  let target =
    change.jumpTo === undefined || change.jumpTo === null ? now : change.jumpTo.getTime();
  if (change.jumpMinutes !== undefined && change.jumpMinutes !== null) {
    target += change.jumpMinutes * 60_000;
  }
  if (target < now - 1000) {
    throw new BadRequest(
      sandbox
        ? 'This sandbox’s clock only goes forward: what the server saw and pushed stays as it was. Reset the sandbox (resetMockWorld) to start again.'
        : 'The mock data source’s clock only goes forward: what the server saw and pushed stays as it was. Reset the mock data source to start again.',
    );
  }
  return target;
}

@Injectable()
export class MockClockService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(MockClockService.name);
  private refresher: NodeJS.Timeout | undefined;
  /** The data sources whose stored clock this pod has put on its Clock. */
  private readonly loaded = new Set<DataSource>();

  constructor(
    private readonly database: Database,
    private readonly clock: Clock,
    private readonly store: MockStore,
  ) {}

  async onModuleInit(): Promise<void> {
    try {
      await this.load();
    } catch (error) {
      // No database (the schema's test), or not migrated yet: the real clock until the next look.
      this.logger.warn(`Couldn’t read the mock data source’s clock: ${String(error)}`);
    }
    // Under tests one process changes it, and the tests' Postgres serves one
    // session at a time: no looking again behind their backs.
    if (underTest()) {
      return;
    }
    this.refresher = setInterval(() => {
      this.load().catch((error: unknown) => {
        this.logger.warn(`Couldn’t read the mock data source’s clock: ${String(error)}`);
      });
    }, REFRESH_MS);
    this.refresher.unref();
  }

  onModuleDestroy(): void {
    clearInterval(this.refresher);
  }

  /** The stored clocks, the mock data source's and each sandbox's, put on this pod's Clock; one gone, taken off. */
  async load(): Promise<void> {
    const rows = await ownClocks(this.database.db);
    const stored = new Set(rows.map((row) => row.dataSource));
    for (const dataSource of [MOCK, ...this.loaded]) {
      if (!stored.has(dataSource)) {
        this.clock.setWarp(dataSource, null);
        this.loaded.delete(dataSource);
      }
    }
    for (const row of rows) {
      this.clock.setWarp(row.dataSource, {
        anchorReal: row.anchorReal.getTime(),
        anchorWorld: row.anchorWorld.getTime(),
        speed: row.speed,
      });
      this.loaded.add(row.dataSource);
    }
  }

  /** The mock data source's time now, in ms. */
  now(): number {
    return this.clock.at(MOCK).getTime();
  }

  /** A data source's clock: the mock data source's unless a sandbox's is asked for. */
  state(dataSource: DataSource = MOCK): MockClockState {
    const warp = this.clock.warpOf(dataSource);
    return {
      now: this.clock.at(dataSource),
      speed: warp?.speed ?? 1,
      ownTime: warp !== undefined,
      realNow: this.clock.now(),
      anchorReal: warp === undefined ? null : new Date(warp.anchorReal),
      anchorWorld: warp === undefined ? null : new Date(warp.anchorWorld),
    };
  }

  /**
   * Changes speed or jumps ahead (or both), from now: the data source's time so
   * far is kept, and its jobs (polls, pushes) are timed again by the new
   * clock, so a jump runs whatever came due at once.
   */
  async set(change: ClockChange, dataSource: DataSource = MOCK): Promise<MockClockState> {
    const current = this.state(dataSource);
    const sandbox = isSandbox(dataSource);
    const most = sandbox ? MOST_SANDBOX_SPEED : MOST_SPEED;
    const speed = change.speed ?? current.speed;
    if (!Number.isFinite(speed) || speed < 0 || speed > most) {
      throw new BadRequest(`speed: 0 (paused) to ${String(most)}`);
    }
    const target = targetOf(change, current.now.getTime(), sandbox);
    const warp: Warp = { anchorReal: current.realNow.getTime(), anchorWorld: target, speed };
    const values = {
      anchorReal: new Date(warp.anchorReal),
      anchorWorld: new Date(warp.anchorWorld),
      speed,
    };
    await sourced(this.database.db, dataSource)
      .insert(mockClock)
      .values(values)
      .onConflictDoUpdate({ target: mockClock.dataSource, set: values });
    this.clock.setWarp(dataSource, warp);
    this.loaded.add(dataSource);
    await this.retime(dataSource);
    return this.state(dataSource);
  }

  /** The data source's jobs, timed by its clock now. */
  retime(dataSource: DataSource = MOCK): Promise<number> {
    return rescheduleDataSource(this.database.db, dataSource, (at) =>
      this.clock.realAt(dataSource, at),
    );
  }

  /** A data source back on the real clock: its stored clock deleted in `db` (a transaction's), and taken off this pod's Clock. */
  async realTime(db: Executor, dataSource: DataSource): Promise<void> {
    await sourced(db, dataSource).delete(mockClock);
    this.clock.setWarp(dataSource, null);
    this.loaded.delete(dataSource);
  }

  /**
   * The mock data source from nothing: its flights, saved flights, polls, pushes,
   * spend and trail gone from the app's tables (the phones stay registered),
   * the mock's own data gone, and its clock back on real time.
   */
  async resetWorld(): Promise<void> {
    await this.database.db.transaction(async (tx) => {
      await emptyDataSource(tx, MOCK, KEPT_ON_RESET);
      await sourced(tx, MOCK).delete(mockClock);
    });
    await this.store.reset();
    this.clock.setWarp(MOCK, null);
  }
}
