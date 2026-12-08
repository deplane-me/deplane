import { sql } from 'drizzle-orm';

import { Database } from '../src/core/database/index.js';
import { minutes } from '../src/time.js';
import { UptimeService } from '../src/uptime/uptime.service.js';
import { startApp, type TestApp } from './support/app.js';

// serverInfo.uptime (docs/server.md, "Uptime"): the server notes each
// minute it runs (a heartbeat as it starts, then one a minute: tests beat by
// hand, on their clock), and a restart after a minute or more with none is
// an outage. uptime.spec.ts has the rules: days across zones, retention.
vi.hoisted(() => {
  process.env.RATE_LIMIT_PER_MINUTE = '1000';
});

const UPTIME = `query ($timeZone: String!) {
  serverInfo {
    uptime(timeZone: $timeZone) {
      timeZone since recordingSince percent upMinutes downMinutes downtimeCount
      days { date upMinutes downMinutes }
      downtimes(limit: 5) { from to minutes }
    }
  }
}`;

interface Uptime {
  timeZone: string;
  since: string;
  recordingSince: string;
  percent: number | null;
  upMinutes: number;
  downMinutes: number;
  downtimeCount: number;
  days: { date: string; upMinutes: number; downMinutes: number }[];
  downtimes: { from: string; to: string; minutes: number }[];
}

const START = '2026-12-01T00:00:10Z';

describe('serverInfo.uptime (e2e)', () => {
  let t: TestApp;

  const ask = async (timeZone = 'UTC') => {
    const { data, errors } = await t.gql<{ serverInfo: { uptime: Uptime } }>(UPTIME, { timeZone });
    expect(errors).toBeUndefined();
    return data.serverInfo.uptime;
  };

  /** A heartbeat each minute for `count` minutes, as the timer would. */
  const runFor = async (count: number) => {
    for (let i = 0; i < count; i += 1) {
      t.clock.advance(minutes(1));
      await t.app.get(UptimeService).beat();
    }
  };

  beforeEach(async () => {
    t = await startApp(START);
    // A fresh record: this file's earlier tests' runs go, then the start's heartbeat again.
    await t.app.get(Database).db.execute(sql`truncate uptime_runs`);
    await t.app.get(UptimeService).beat();
  });

  afterEach(async () => {
    await t.close();
  });

  it('records a restart’s gap as downtime, the minutes it was away', async () => {
    // Up 00:00 to 01:00: 61 minutes.
    await runFor(60);
    await t.close();
    // Off from 01:01; back at 01:12, as the app starts.
    t = await startApp('2026-12-01T01:12:30Z');
    const uptime = await ask();
    expect(uptime).toMatchObject({
      timeZone: 'UTC',
      since: '2026-12-01T01:12:00Z',
      recordingSince: '2026-12-01T00:00:00Z',
      upMinutes: 62,
      downMinutes: 11,
      downtimeCount: 1,
      downtimes: [{ from: '2026-12-01T01:01:00Z', to: '2026-12-01T01:12:00Z', minutes: 11 }],
    });
    expect(uptime.percent).toBeCloseTo((62 / 73) * 100, 6);
    expect(uptime.days).toHaveLength(30);
    expect(uptime.days[0]).toEqual({ date: '2026-11-02', upMinutes: 0, downMinutes: 0 });
    expect(uptime.days.at(-1)).toEqual({ date: '2026-12-01', upMinutes: 62, downMinutes: 11 });
  });

  it('counts a restart back within the minute as no downtime', async () => {
    await runFor(5);
    await t.close();
    // Stopped at 00:05:20, started again at 00:05:50: the minute has its heartbeat.
    t = await startApp('2026-12-01T00:05:50Z');
    await runFor(1);
    const uptime = await ask();
    expect(uptime).toMatchObject({ downMinutes: 0, downtimeCount: 0, downtimes: [], percent: 100 });
    expect(uptime.upMinutes).toBe(7);
  });

  it('notes each minute once, with two processes beating', async () => {
    await runFor(2);
    // A second process's heartbeat in the same minute changes nothing.
    await t.app.get(UptimeService).beat();
    expect((await ask()).upMinutes).toBe(3);
  });

  it('answers in the zone asked for, and refuses one that isn’t', async () => {
    // 00:00 UTC on Dec 1 is still Nov 30 in New York.
    const uptime = await ask('America/New_York');
    expect(uptime.days.at(-1)).toEqual({ date: '2026-11-30', upMinutes: 1, downMinutes: 0 });
    const { errors } = await t.gql(UPTIME, { timeZone: 'Mars/Olympus_Mons' });
    expect(errors?.[0]?.extensions.code).toBe('BAD_INPUT');
  });

  it('answers on a request in the preview too: the server’s own uptime', async () => {
    const { data, errors } = await t.preview<{ serverInfo: { uptime: Uptime } }>(UPTIME, {
      timeZone: 'UTC',
    });
    expect(errors).toBeUndefined();
    expect(data.serverInfo.uptime.upMinutes).toBe(1);
  });
});
