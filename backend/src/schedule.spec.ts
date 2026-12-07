import { scheduleReport } from './schedule.js';

// '' for POLL_SCHEDULE_JSON: the shipped table, whatever the environment says.

describe('npm run schedule', () => {
  it('prints every poll of a flight that long, and what it all costs', () => {
    const lines = scheduleReport(['--hours', '5.5'], '').split('\n');
    expect(lines[0]).toBe(
      'Schedule 2026-12-03.1: a 5.5 h flight, saved 10 days out (T is its departure)',
    );
    expect(lines).toContain(
      'T-6:00    first-live-look   $0.030  the flight, the aircraft’s day, origin delays, destination delays',
    );
    expect(lines.at(-1)).toBe('30 polls, 42 calls, $0.250');
  });

  it('costs a proposed table, and gives JSON', () => {
    const table = JSON.stringify({ version: 'proposed', taxiOut: 2 });
    expect(scheduleReport(['--hours', '3'], table).split('\n')[0]).toContain('Schedule proposed');
    expect(JSON.parse(scheduleReport(['--hours', '3', '--json'], ''))).toMatchObject({
      costUsd: 0.245,
    });
    expect(() => scheduleReport(['--hours', '0'], '')).toThrow(/--hours/u);
  });
});
