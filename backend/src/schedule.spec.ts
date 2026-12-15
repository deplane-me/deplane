import { SHIPPED_SCHEDULE } from './flights/poll-schedule.js';
import { scheduleReport } from './schedule.js';

// '' for POLL_SCHEDULE_JSON: the shipped table, whatever the environment says.

describe('npm run schedule', () => {
  it('prints every poll of a flight that long, and what it all costs', () => {
    const lines = scheduleReport(['--hours', '5.5'], '').split('\n');
    expect(lines[0]).toBe(
      `Schedule ${SHIPPED_SCHEDULE.version}: a 5.5 h flight, saved 10 days out (T is its departure)`,
    );
    expect(lines).toContain('T-6:00    first-live-look   $0.010  the flight, the aircraft’s day');
    expect(lines.at(-1)).toBe('30 polls, 37 calls, $0.200');
  });

  it('costs a proposed table, and gives JSON', () => {
    const table = JSON.stringify({ version: 'proposed', taxiOut: 2 });
    expect(scheduleReport(['--hours', '3'], table).split('\n')[0]).toContain('Schedule proposed');
    expect(JSON.parse(scheduleReport(['--hours', '3', '--json'], ''))).toMatchObject({
      costUsd: 0.195,
    });
    expect(() => scheduleReport(['--hours', '0'], '')).toThrow(/--hours/u);
  });
});
