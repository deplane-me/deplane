import { Injectable } from '@nestjs/common';

import type { DataSource } from './data-source.js';

/**
 * A data source's own time: from `anchorReal` (by the real clock) its time was
 * `anchorWorld`, and it runs `speed` times as fast; 0 is paused. The mock
 * data source's time-lapse (src/aeroapi-mock/clock.service.ts) sets one; live and
 * the preview never have one, so they're always on the real clock.
 */
export interface Warp {
  anchorReal: number;
  anchorWorld: number;
  speed: number;
}

/** The latest instant a Date holds: when a paused data source's next thing comes. */
const NEVER = 8.64e15;

/** A data source's time at a real instant. */
export const worldTime = (warp: Warp, real: number): number =>
  warp.anchorWorld + (real - warp.anchorReal) * warp.speed;

/** The real instant a data source's time reaches `at` (never, while it's paused). */
export function realTime(warp: Warp, at: number): number {
  if (warp.speed <= 0) {
    return at <= warp.anchorWorld ? warp.anchorReal : NEVER;
  }
  return warp.anchorReal + (at - warp.anchorWorld) / warp.speed;
}

// One for every Clock: Nest makes a Clock per module that provides one.
const warps = new Map<DataSource, Warp>();

/**
 * The time, from one place: polling, freshness, budgets and the fake
 * provider's flights all read it. Tests replace it with one they move
 * (test/support/app.ts's FixedClock), which moves every data source's time with it.
 *
 * `now()` is the real time; `at(dataSource)` a data source's, which is the real time
 * unless the data source runs on a clock of its own (a Warp: the mock data source's
 * time-lapse). Whatever happens to a data source's flights reads `at(dataSource)`;
 * the job queue, which runs on the real clock, is given `realAt(dataSource, …)`.
 */
@Injectable()
export class Clock {
  now(): Date {
    return new Date();
  }

  /** A data source's time now: its warp's, else the real time. */
  at(dataSource: DataSource): Date {
    const warp = warps.get(dataSource);
    const real = this.now();
    return warp === undefined ? real : new Date(worldTime(warp, real.getTime()));
  }

  /** When, on the real clock, a data source's time reaches `at`: for the job queue. */
  realAt(dataSource: DataSource, at: Date): Date {
    const warp = warps.get(dataSource);
    return warp === undefined ? at : new Date(realTime(warp, at.getTime()));
  }

  /** The data sources on their own time. */
  ownTimeDataSources(): DataSource[] {
    return [...warps.keys()];
  }

  /** The data source's warp, if it runs on its own time. */
  warpOf(dataSource: DataSource): Warp | undefined {
    return warps.get(dataSource);
  }

  /** Puts a data source on its own time, or (null) back on the real clock. */
  setWarp(dataSource: DataSource, warp: Warp | null): void {
    if (warp === null) {
      warps.delete(dataSource);
    } else {
      warps.set(dataSource, warp);
    }
  }
}
