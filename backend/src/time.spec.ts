import {
  addDays,
  clockOf,
  daysBetween,
  isLocalDate,
  isoSeconds,
  isTimeZone,
  localDateOf,
  utcWindowOf,
  zonedToUtc,
} from './time.js';

describe('time', () => {
  it('turns a local date and clock into UTC, in the zone', () => {
    expect(zonedToUtc('2026-11-27', '22:55', 'America/Los_Angeles').toISOString()).toBe(
      '2026-11-28T06:55:00.000Z',
    );
    expect(zonedToUtc('2026-12-12', '11:35', 'Australia/Melbourne').toISOString()).toBe(
      '2026-12-12T00:35:00.000Z',
    );
    // Summer time in the north.
    expect(zonedToUtc('2026-07-01', '09:00', 'Europe/Lisbon').toISOString()).toBe(
      '2026-07-01T08:00:00.000Z',
    );
  });

  it('knows an IANA zone from anything else', () => {
    expect(isTimeZone('Pacific/Kiritimati')).toBe(true);
    expect(isTimeZone('UTC')).toBe(true);
    expect(isTimeZone('Mars/Olympus_Mons')).toBe(false);
    expect(isTimeZone('')).toBe(false);
    expect(isTimeZone(null)).toBe(false);
  });

  it('uses the new offset just after the US springs forward', () => {
    const at = zonedToUtc('2026-03-08', '03:30', 'America/New_York');
    expect(at.toISOString()).toBe('2026-03-08T07:30:00.000Z');
  });

  it('says the local date and clock of an instant', () => {
    const at = new Date('2026-11-28T06:55:00Z');
    expect(localDateOf(at, 'America/Los_Angeles')).toBe('2026-11-27');
    expect(localDateOf(at, 'Australia/Melbourne')).toBe('2026-11-28');
    expect(clockOf(at, 'America/Los_Angeles')).toBe('10:55 PM');
  });

  it('adds and counts days', () => {
    expect(addDays('2026-11-30', 1)).toBe('2026-12-01');
    expect(addDays('2026-01-01', -1)).toBe('2025-12-31');
    expect(daysBetween('2026-11-27', '2026-12-12')).toBe(15);
  });

  it('knows a real date from a malformed one', () => {
    expect(isLocalDate('2026-11-27')).toBe(true);
    expect(isLocalDate('2026-02-30')).toBe(false);
    expect(isLocalDate('27/11/2026')).toBe(false);
  });

  it('covers every zone’s version of a local date in its UTC window', () => {
    const { start, end } = utcWindowOf('2026-11-27');
    expect(start.toISOString()).toBe('2026-11-26T10:00:00.000Z');
    expect(end.toISOString()).toBe('2026-11-28T12:00:00.000Z');
  });

  it('writes instants to the second', () => {
    expect(isoSeconds(new Date('2026-11-28T03:10:00.123Z'))).toBe('2026-11-28T03:10:00Z');
  });
});
