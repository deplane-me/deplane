import { EnvSchema } from '../env.js';
import { deepMerge, scheduleFrom, SHIPPED_SCHEDULE } from './poll-schedule.js';

/** An override of the departure bands alone. */
const bands = (list: unknown[]) => JSON.stringify({ departure: { bands: list } });

describe('the poll schedule table', () => {
  it('ships a table that checks, with a version', () => {
    expect(SHIPPED_SCHEDULE.version).toMatch(/\S/u);
    expect(scheduleFrom('')).toBe(SHIPPED_SCHEDULE);
    expect(scheduleFrom(' ')).toBe(SHIPPED_SCHEDULE);
  });

  it('merges an override over it: objects key by key, arrays whole', () => {
    const schedule = scheduleFrom(
      JSON.stringify({ version: 'trial', taxiOut: 3, conditions: { reuseWithin: 45 } }),
    );
    expect(schedule).toMatchObject({
      version: 'trial',
      taxiOut: 3,
      conditions: { reuseWithin: 45, maxAge: 180 },
      departure: SHIPPED_SCHEDULE.departure,
    });
    expect(deepMerge({ a: [1, 2], b: { c: 1, d: 2 } }, { a: [3], b: { d: 4 } })).toEqual({
      a: [3],
      b: { c: 1, d: 4 },
    });
  });

  it('refuses bands that leave a gap, overlap or don’t reach the mark', () => {
    expect(() =>
      scheduleFrom(
        bands([
          { name: 'a', from: 600, until: 120, every: 60 },
          { name: 'b', from: 100, until: 0, every: 10 },
        ]),
      ),
    ).toThrow(/departure\.bands\.1: starts at 100/u);
    expect(() => scheduleFrom(bands([{ name: 'a', from: 600, until: 60, every: 60 }]))).toThrow(
      /the last band must end at 0/u,
    );
    expect(() => scheduleFrom(bands([{ name: 'a', from: 60, until: 120, every: 60 }]))).toThrow(
      /from must be after until/u,
    );
    expect(() => scheduleFrom(bands([{ name: 'a', from: 4000, until: 0, every: 10 }]))).toThrow(
      /inside liveFrom/u,
    );
  });

  it('refuses durations that aren’t positive, and steps out of order', () => {
    expect(() => scheduleFrom(JSON.stringify({ taxiOut: 0 }))).toThrow(/taxiOut/u);
    expect(() => scheduleFrom(JSON.stringify({ searchCacheFor: -5 }))).toThrow(/searchCacheFor/u);
    expect(() => scheduleFrom(JSON.stringify({ taxiInStopAfter: 0 }))).toThrow(/taxiInStopAfter/u);
    expect(() => scheduleFrom(JSON.stringify({ taxiIn: 10, taxiInStopAfter: 5 }))).toThrow(
      /taxiInStopAfter: must be at least taxiIn/u,
    );
    expect(() =>
      scheduleFrom(
        JSON.stringify({
          enRoute: {
            overdue: [
              { name: 'a', after: 0, every: 10 },
              { name: 'b', after: 0, every: 30 },
            ],
          },
        }),
      ),
    ).toThrow(/steps must go later/u);
    expect(() => scheduleFrom('{ nope')).toThrow(/isn’t JSON/u);
  });

  it('stops the app starting with a bad POLL_SCHEDULE_JSON', () => {
    const env = { APNS_HOST: 'http://127.0.0.1:1' };
    expect(EnvSchema.safeParse({ ...env, POLL_SCHEDULE_JSON: '{"taxiIn":5}' }).success).toBe(true);
    const bad = EnvSchema.safeParse({ ...env, POLL_SCHEDULE_JSON: '{"taxiIn":-1}' });
    expect(bad.error?.issues.map((issue) => issue.path.join('.'))).toEqual(['POLL_SCHEDULE_JSON']);
  });
});
