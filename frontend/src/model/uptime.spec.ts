import { percentText, uptimeText } from './uptime.ts';

describe('uptime', () => {
  const now = new Date('2026-12-08T12:00:00Z');

  it('never rounds a percent up to 100', () => {
    expect(percentText(100)).toBe('100%');
    expect(percentText(99.9999)).toBe('99.99%');
    expect(percentText(99.9648)).toBe('99.96%');
    expect(percentText(94.5)).toBe('94.50%');
  });

  it('says how many days it covers', () => {
    expect(uptimeText({ percent: 99.97, recordingSince: '2026-10-01T00:00:00Z' }, now)).toBe(
      '99.97% · 30 days',
    );
    expect(uptimeText({ percent: 100, recordingSince: '2026-12-06T15:30:00Z' }, now)).toBe(
      '100% · 2 days',
    );
    expect(uptimeText({ percent: 100, recordingSince: '2026-12-08T11:00:00Z' }, now)).toBe(
      '100% · 1 day',
    );
  });

  it('says nothing for a server that doesn’t record it', () => {
    expect(uptimeText(null, now)).toBeNull();
    expect(uptimeText(undefined, now)).toBeNull();
    expect(uptimeText({ percent: null, recordingSince: '2026-12-08T11:00:00Z' }, now)).toBeNull();
  });
});
