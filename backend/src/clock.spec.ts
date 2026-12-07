import { Clock, realTime, worldTime } from './clock.js';
import { PREVIEW, LIVE, MOCK } from './data-source.js';

// A data source's own time (a Warp) against the real clock: the arithmetic both
// ways, and Clock reading a data source's warp, or the real time without one. The
// warps are shared by every Clock, so each test takes its own off again.

const REAL = Date.parse('2026-11-30T12:00:00Z');
const WORLD = Date.parse('2026-12-01T08:00:00Z');
const MINUTE = 60_000;

/** A Clock stood still at `real`. */
const clockAt = (real: number) => Object.assign(new Clock(), { now: () => new Date(real) });

afterEach(() => {
  new Clock().setWarp(MOCK, null);
});

describe('a data source’s time', () => {
  it('runs from its anchor at its speed', () => {
    const warp = { anchorReal: REAL, anchorWorld: WORLD, speed: 60 };
    expect(worldTime(warp, REAL)).toBe(WORLD);
    expect(worldTime(warp, REAL + MINUTE)).toBe(WORLD + 60 * MINUTE);
    // Before the anchor too: the line runs both ways.
    expect(worldTime(warp, REAL - MINUTE)).toBe(WORLD - 60 * MINUTE);
  });

  it('is the real instant it falls due, the other way round', () => {
    const warp = { anchorReal: REAL, anchorWorld: WORLD, speed: 60 };
    expect(realTime(warp, WORLD + 60 * MINUTE)).toBe(REAL + MINUTE);
    expect(realTime(warp, worldTime(warp, REAL + 7 * MINUTE))).toBe(REAL + 7 * MINUTE);
  });

  it('stands still while paused: what’s past is due at the pause, what’s ahead never', () => {
    const warp = { anchorReal: REAL, anchorWorld: WORLD, speed: 0 };
    expect(worldTime(warp, REAL + 10 * MINUTE)).toBe(WORLD);
    expect(realTime(warp, WORLD - MINUTE)).toBe(REAL);
    expect(realTime(warp, WORLD)).toBe(REAL);
    expect(realTime(warp, WORLD + MINUTE)).toBe(8.64e15);
    // Still a Date: the job queue can hold it.
    expect(Number.isNaN(new Date(realTime(warp, WORLD + MINUTE)).getTime())).toBe(false);
  });

  it('jumps with a new anchor: a later data source time, at the same real instant', () => {
    const clock = clockAt(REAL + 5 * MINUTE);
    clock.setWarp(MOCK, { anchorReal: REAL, anchorWorld: WORLD, speed: 1 });
    expect(clock.at(MOCK).getTime()).toBe(WORLD + 5 * MINUTE);
    clock.setWarp(MOCK, {
      anchorReal: REAL + 5 * MINUTE,
      anchorWorld: WORLD + 3 * 60 * MINUTE,
      speed: 1,
    });
    expect(clock.at(MOCK).getTime()).toBe(WORLD + 3 * 60 * MINUTE);
    expect(clock.realAt(MOCK, new Date(WORLD + 3 * 60 * MINUTE + MINUTE)).getTime()).toBe(
      REAL + 6 * MINUTE,
    );
  });
});

describe('the Clock', () => {
  it('is the real time for a data source with no warp, both ways', () => {
    const clock = clockAt(REAL);
    const at = new Date(WORLD);
    expect(clock.at(LIVE).getTime()).toBe(REAL);
    expect(clock.at(MOCK).getTime()).toBe(REAL);
    expect(clock.realAt(LIVE, at)).toBe(at);
    expect(clock.ownTimeDataSources()).toEqual([]);
    expect(clock.warpOf(MOCK)).toBeUndefined();
  });

  it('reads a warped data source’s time, and only that data source’s', () => {
    const clock = clockAt(REAL + 2 * MINUTE);
    const warp = { anchorReal: REAL, anchorWorld: WORLD, speed: 60 };
    clock.setWarp(MOCK, warp);
    expect(clock.at(MOCK).getTime()).toBe(WORLD + 120 * MINUTE);
    expect(clock.realAt(MOCK, new Date(WORLD + 180 * MINUTE)).getTime()).toBe(REAL + 3 * MINUTE);
    expect(clock.at(LIVE).getTime()).toBe(REAL + 2 * MINUTE);
    expect(clock.at(PREVIEW).getTime()).toBe(REAL + 2 * MINUTE);
    expect(clock.ownTimeDataSources()).toEqual([MOCK]);
    expect(clock.warpOf(MOCK)).toEqual(warp);
    // Every Clock shares the warps: Nest makes more than one.
    expect(clockAt(REAL).at(MOCK).getTime()).toBe(WORLD);
  });

  it('puts a data source back on the real clock with setWarp(null)', () => {
    const clock = clockAt(REAL);
    clock.setWarp(MOCK, { anchorReal: REAL, anchorWorld: WORLD, speed: 60 });
    clock.setWarp(MOCK, null);
    expect(clock.at(MOCK).getTime()).toBe(REAL);
    expect(clock.ownTimeDataSources()).toEqual([]);
    expect(clock.warpOf(MOCK)).toBeUndefined();
  });

  it('is the real time now, with no stand-in', () => {
    const before = Date.now();
    const now = new Clock().now().getTime();
    expect(now).toBeGreaterThanOrEqual(before);
    expect(now).toBeLessThanOrEqual(Date.now());
  });
});
