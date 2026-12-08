import { beatIn, deleteBefore, gapsOf, minuteOf, type Run, summarize } from './uptime.js';

const at = (iso: string): Date => new Date(iso);
const run = (startedAt: string, lastBeat: string): Run => ({
  startedAt: at(startedAt),
  lastBeat: at(lastBeat),
});

describe('uptime', () => {
  describe('a heartbeat', () => {
    it('starts the first run', () => {
      expect(beatIn(undefined, at('2026-12-08T10:00:00Z'))).toEqual({
        kind: 'start',
        downtime: null,
      });
    });

    it('extends the run into the next minute', () => {
      const latest = run('2026-12-08T09:00:00Z', '2026-12-08T09:59:00Z');
      expect(beatIn(latest, at('2026-12-08T10:00:00Z'))).toEqual({ kind: 'extend' });
    });

    it('does nothing for a minute noted already (another process beat in it)', () => {
      const latest = run('2026-12-08T09:00:00Z', '2026-12-08T10:00:00Z');
      expect(beatIn(latest, at('2026-12-08T10:00:00Z'))).toEqual({ kind: 'noted' });
      // A clock that went back.
      expect(beatIn(latest, at('2026-12-08T09:58:00Z'))).toEqual({ kind: 'noted' });
    });

    it('starts a new run after a missed minute, and the gap is the downtime', () => {
      const latest = run('2026-12-08T09:00:00Z', '2026-12-08T09:50:00Z');
      expect(beatIn(latest, at('2026-12-08T10:02:00Z'))).toEqual({
        kind: 'start',
        downtime: {
          from: at('2026-12-08T09:51:00Z'),
          to: at('2026-12-08T10:02:00Z'),
          minutes: 11,
        },
      });
    });

    it('counts one minute missed by a slow restart as a minute down', () => {
      const latest = run('2026-12-08T09:00:00Z', '2026-12-08T09:50:00Z');
      expect(beatIn(latest, at('2026-12-08T09:52:00Z'))).toMatchObject({
        kind: 'start',
        downtime: { minutes: 1 },
      });
    });

    it('is in whole minutes', () => {
      expect(minuteOf(at('2026-12-08T09:50:59.999Z'))).toEqual(at('2026-12-08T09:50:00Z'));
    });
  });

  it('finds the gaps between runs, in any order', () => {
    const runs = [
      run('2026-12-03T12:12:00Z', '2026-12-08T10:00:00Z'),
      run('2026-11-01T00:00:00Z', '2026-12-03T12:00:00Z'),
    ];
    expect(gapsOf(runs)).toEqual([
      { from: at('2026-12-03T12:01:00Z'), to: at('2026-12-03T12:12:00Z'), minutes: 11 },
    ]);
  });

  describe('the summary', () => {
    const now = at('2026-12-08T10:00:30Z');

    it('is nothing with nothing recorded', () => {
      expect(summarize([], now, 'UTC')).toBeNull();
    });

    it('counts 30 days, up and down, today so far', () => {
      const runs = [
        run('2026-10-01T00:00:00Z', '2026-11-14T08:00:00Z'),
        // 3 minutes down on Nov 14.
        run('2026-11-14T08:04:00Z', '2026-12-03T12:00:00Z'),
        // 12 on Dec 3.
        run('2026-12-03T12:13:00Z', '2026-12-08T10:00:00Z'),
      ];
      const summary = summarize(runs, now, 'UTC');
      expect(summary?.days).toHaveLength(30);
      expect(summary?.days[0]).toEqual({ date: '2026-11-09', upMinutes: 1440, downMinutes: 0 });
      expect(summary?.days.find((day) => day.date === '2026-11-14')).toEqual({
        date: '2026-11-14',
        upMinutes: 1437,
        downMinutes: 3,
      });
      expect(summary?.days.find((day) => day.date === '2026-12-03')?.downMinutes).toBe(12);
      // Today: 10 hours and the minute in progress, which has its heartbeat.
      expect(summary?.days.at(-1)).toEqual({ date: '2026-12-08', upMinutes: 601, downMinutes: 0 });
      expect(summary?.downMinutes).toBe(15);
      expect(summary?.upMinutes).toBe(29 * 1440 + 601 - 15);
      expect(summary?.percent).toBeCloseTo(99.9648, 3);
      expect(summary?.since).toEqual(at('2026-12-03T12:13:00Z'));
      expect(summary?.recordingSince).toEqual(at('2026-10-01T00:00:00Z'));
      expect(summary?.downtimes.map((gap) => gap.minutes)).toEqual([12, 3]);
    });

    it('leaves the days before the record started empty', () => {
      const summary = summarize([run('2026-12-06T15:30:00Z', '2026-12-08T10:00:00Z')], now, 'UTC');
      expect(summary?.days.slice(0, 27).every((day) => day.upMinutes + day.downMinutes === 0)).toBe(
        true,
      );
      expect(summary?.days[27]).toEqual({ date: '2026-12-06', upMinutes: 510, downMinutes: 0 });
      expect(summary?.percent).toBe(100);
      expect(summary?.recordingSince).toEqual(at('2026-12-06T15:30:00Z'));
    });

    it('splits an outage across midnight in the zone asked for', () => {
      // Down 23:50 to 00:20 in New York (04:50 to 05:20 UTC): 10 minutes on Dec 4, 20 on Dec 5.
      const runs = [
        run('2026-11-01T00:00:00Z', '2026-12-05T04:49:00Z'),
        run('2026-12-05T05:20:00Z', '2026-12-08T10:00:00Z'),
      ];
      const ny = summarize(runs, now, 'America/New_York');
      expect(ny?.days.find((day) => day.date === '2026-12-04')?.downMinutes).toBe(10);
      expect(ny?.days.find((day) => day.date === '2026-12-05')?.downMinutes).toBe(20);
      expect(ny?.days.at(-1)?.date).toBe('2026-12-08');
      // The same outage is all on Dec 5 in UTC.
      const utc = summarize(runs, now, 'UTC');
      expect(utc?.days.find((day) => day.date === '2026-12-05')?.downMinutes).toBe(30);
      expect(utc?.days.find((day) => day.date === '2026-12-04')?.downMinutes).toBe(0);
    });

    it('works in a zone a quarter hour off, and lists only the outages in the days', () => {
      const runs = [
        run('2026-10-01T00:00:00Z', '2026-10-10T00:00:00Z'),
        run('2026-10-10T01:00:00Z', '2026-12-08T10:00:00Z'),
      ];
      const kathmandu = summarize(runs, now, 'Asia/Kathmandu');
      expect(kathmandu?.days).toHaveLength(30);
      expect(kathmandu?.downMinutes).toBe(0);
      expect(kathmandu?.downtimes).toEqual([]);
      expect(kathmandu?.days.at(-1)?.date).toBe('2026-12-08');
      // 15:45 there: the minute in progress, and every one since midnight.
      expect(kathmandu?.days.at(-1)?.upMinutes).toBe(15 * 60 + 46);
    });

    it('lists an outage that began before the days, whole', () => {
      const runs = [
        run('2026-10-01T00:00:00Z', '2026-11-08T23:00:00Z'),
        run('2026-11-09T01:00:00Z', '2026-12-08T10:00:00Z'),
      ];
      const summary = summarize(runs, now, 'UTC');
      expect(summary?.downtimes).toEqual([
        { from: at('2026-11-08T23:01:00Z'), to: at('2026-11-09T01:00:00Z'), minutes: 119 },
      ]);
      // Only its hour on the first day counts.
      expect(summary?.downMinutes).toBe(60);
    });
  });

  describe('retention', () => {
    const cutoff = at('2026-10-29T10:00:00Z');

    it('keeps the latest run that ended before the cutoff, so the gap after it shows', () => {
      const runs = [
        run('2026-09-01T00:00:00Z', '2026-09-10T00:00:00Z'),
        run('2026-09-11T00:00:00Z', '2026-10-01T00:00:00Z'),
        run('2026-11-20T00:00:00Z', '2026-12-08T10:00:00Z'),
      ];
      expect(deleteBefore(runs, cutoff)).toEqual(at('2026-10-01T00:00:00Z'));
    });

    it('deletes nothing with one run or none before the cutoff', () => {
      expect(
        deleteBefore([run('2026-09-01T00:00:00Z', '2026-12-08T10:00:00Z')], cutoff),
      ).toBeNull();
      expect(
        deleteBefore(
          [
            run('2026-09-01T00:00:00Z', '2026-10-01T00:00:00Z'),
            run('2026-10-02T00:00:00Z', '2026-12-08T10:00:00Z'),
          ],
          cutoff,
        ),
      ).toBeNull();
    });
  });
});
