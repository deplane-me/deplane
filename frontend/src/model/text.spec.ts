import {
  ago,
  boardTime,
  capMoney,
  clockTime,
  duration,
  money,
  percent,
  price,
  seconds,
  tag,
  valueOrDash,
} from './text.ts';

// The Mac app's cases (MenuTextTests.swift, DesignTests.swift,
// DashboardTests.swift), so the web and the Mac say the same.

/** 2026-11-15T12:00:00Z. */
const now = new Date(1_794_744_000_000);
const before = (s: number) => new Date(now.getTime() - s * 1000);

describe('the board’s words', () => {
  it('says how long: uptime and durations', () => {
    expect(duration(before(45), now)).toBe('45 s');
    expect(duration(before(12 * 60 + 5), now)).toBe('12 min');
    expect(duration(before(3 * 3600), now)).toBe('3 h');
    expect(duration(before(3 * 3600 + 5 * 60), now)).toBe('3 h 5 min');
    expect(duration(before(2 * 86_400 + 4 * 3600 + 59), now)).toBe('2 d 4 h');
    expect(duration(before(3 * 86_400), now)).toBe('3 d');
    expect(duration(before(-5), now)).toBe('0 s');
  });

  it('says how long ago', () => {
    expect(ago(before(2), now)).toBe('just now');
    expect(ago(before(40), now)).toBe('40 s ago');
    expect(ago(before(150), now)).toBe('2 min ago');
    expect(ago(before(3 * 3600), now)).toBe('3 h ago');
    expect(ago(before(86_400), now)).toBe('1 day ago');
    expect(ago(before(3 * 86_400), now)).toBe('3 days ago');
  });

  it('writes money: dollars and cents, a call’s price, a cap', () => {
    expect(money(1.42)).toBe('$1.42');
    expect(money(5)).toBe('$5.00');
    expect(money(1234.5)).toBe('$1,234.50');
    expect(price(0.005)).toBe('$0.005');
    expect(price(0.12)).toBe('$0.12');
    expect(capMoney(5)).toBe('$5');
    expect(capMoney(2.5)).toBe('$2.50');
    expect(seconds(0.12)).toBe('0.1 s');
    expect(seconds(2)).toBe('2.0 s');
    expect(seconds(12.4)).toBe('12 s');
  });

  it('writes a share, rounded down', () => {
    expect(percent(0.8166)).toBe('81.6%');
    expect(percent(0.99996)).toBe('99.9%');
    expect(percent(1)).toBe('100%');
    expect(percent(null)).toBe('—');
  });

  it('tells times in 12 hours', () => {
    // 12:00 UTC is 7:00 AM in New York.
    expect(boardTime(now, 'America/New_York')).toBe('7:00');
    expect(boardTime(new Date('2026-11-15T19:51:00Z'), 'UTC')).toBe('7:51');
    expect(boardTime(new Date('2026-11-15T00:05:00Z'), 'UTC')).toBe('12:05');
    expect(clockTime(new Date('2026-11-15T19:51:00Z'), 'UTC')).toBe('7:51 PM');
    expect(clockTime(new Date('2026-11-15T09:00:00Z'), 'UTC')).toBe('9 AM');
    expect(clockTime(new Date('2026-11-15T12:30:00Z'), 'UTC')).toBe('12:30 PM');
  });

  it('writes tags in caps, and a dash for nothing', () => {
    expect(tag('monthly_cap')).toBe('MONTHLY CAP');
    expect(tag(' Monthly   cap ')).toBe('MONTHLY CAP');
    expect(tag('')).toBe('');
    expect(valueOrDash('G94')).toBe('G94');
    expect(valueOrDash(' ')).toBe('—');
    expect(valueOrDash(null)).toBe('—');
  });
});
